package ggc

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"net"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	crtURL        = "https://crt.name/v1/search?apex=googlevideo.com" // free tier: 100 requests per IP per day
	refreshEvery  = 24 * time.Hour
	maxCandidates = 50000 // bounds the DNS work if crt.name ever returns junk
	maxNode       = 32
	maxSite       = 128
	probeWorkers  = 16
)

// Same substitution table as http/ui/src/utils/ggc.ts.
const (
	cipherChars = "0123456789abcdefghijklmnopqrstuvwxyz"
	plainChars  = "uzpkfa50vqlgb61wrmhc72xsnid83ytoje94"
)

func mapChars(s, from, to string) string {
	b := []byte(s)
	for i, c := range b {
		if j := strings.IndexByte(from, c); j >= 0 {
			b[i] = to[j]
		}
	}
	return string(b)
}

func decode(label string) string { return mapChars(label, cipherChars, plainChars) }
func encode(name string) string  { return mapChars(name, plainChars, cipherChars) }

// crt.name lists rrN---sn-x, rN.sn-x and bare sn-x names; the label is all a cluster needs.
var labelRE = regexp.MustCompile(`^(?:r{1,2}\d{1,3}(?:---|\.))?sn-([a-z0-9]+(?:-[a-z0-9]+)*)\.googlevideo\.com$`)

var offnetRE = regexp.MustCompile(`^([a-z0-9]+)-([a-z]{3})(\d+)$`)

// Cluster is one live cache cluster. Its nodes are rr1 to rrN, and Sources says where the
// name came from: "crt" (crt.name), "user" (looked up here) or "guess" (a nearby site number).
type Cluster struct {
	Label   string   `json:"label"`
	Nodes   int      `json:"nodes"`
	Sources []string `json:"sources"`
}

type catalogData struct {
	Updated  time.Time `json:"updated"`
	Clusters []Cluster `json:"clusters"`
}

// Catalog is the DNS-checked list of known clusters, rebuilt once a day.
type Catalog struct {
	path    string
	resolve func(ctx context.Context, host string) (bool, error)

	mu       sync.RWMutex
	data     catalogData
	js, gzjs []byte
}

// OpenCatalog loads the catalog file at path; a missing file starts an empty catalog.
func OpenCatalog(path string) *Catalog {
	c := &Catalog{path: path, resolve: lookup}
	d := catalogData{Clusters: []Cluster{}}
	data, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(data, &d)
	}
	if err != nil && !os.IsNotExist(err) {
		log.Printf("GGC catalog: failed to load %s: %v", path, err)
		d = catalogData{Clusters: []Cluster{}}
	}
	c.set(d)
	return c
}

// JSON returns the catalog as JSON, plain and gzipped, ready to serve.
func (c *Catalog) JSON() (plain, gz []byte) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.js, c.gzjs
}

func (c *Catalog) set(d catalogData) []byte {
	js, err := json.Marshal(d)
	if err != nil {
		log.Printf("GGC catalog: failed to marshal: %v", err)
		return nil
	}
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	zw.Write(js)
	zw.Close()
	c.mu.Lock()
	c.data, c.js, c.gzjs = d, js, buf.Bytes()
	c.mu.Unlock()
	return js
}

// Run rebuilds the catalog whenever it is a day old. Call it in its own goroutine.
func (c *Catalog) Run(h *History) {
	for {
		c.mu.RLock()
		next := c.data.Updated.Add(refreshEvery)
		c.mu.RUnlock()
		time.Sleep(time.Until(next))

		start := time.Now()
		crt, err := fetchCRT(context.Background())
		if err != nil {
			// Still refresh: the last catalog keeps crt.name's names, so only its new ones wait a day.
			log.Printf("GGC catalog: crt.name fetch failed: %v", err)
		}
		d := c.refresh(context.Background(), crt, h.List())
		if js := c.set(d); js != nil {
			if err := writeAtomic(c.path, js); err != nil {
				log.Printf("GGC catalog: %v", err)
			}
		}
		log.Printf("GGC catalog: %d live clusters (%d names from crt.name) in %s", len(d.Clusters), len(crt), time.Since(start).Round(time.Second))
	}
}

// refresh checks every known label in DNS, then guesses neighbours of the live ISP caches.
func (c *Catalog) refresh(ctx context.Context, crt []string, users []Entry) catalogData {
	c.mu.RLock()
	prev := c.data.Clusters
	c.mu.RUnlock()

	sources := make(map[string][]string)
	add := func(label, src string) {
		if sources[label] == nil && len(sources) >= maxCandidates {
			return
		}
		if !slices.Contains(sources[label], src) {
			sources[label] = append(sources[label], src)
		}
	}
	old := make(map[string]int, len(prev))
	for _, p := range prev {
		old[p.Label] = p.Nodes
		for _, s := range p.Sources {
			add(p.Label, s)
		}
	}
	for _, l := range crt {
		add(l, "crt")
	}
	for _, e := range users {
		add(e.Label, "user")
	}

	live := c.probe(ctx, slices.Collect(maps.Keys(sources)), old)
	var guesses []string
	for _, g := range guess(slices.Collect(maps.Keys(live))) {
		if sources[g] == nil {
			add(g, "guess")
			guesses = append(guesses, g)
		}
	}
	maps.Copy(live, c.probe(ctx, guesses, old))

	d := catalogData{Updated: time.Now().UTC(), Clusters: make([]Cluster, 0, len(live))}
	for l, n := range live {
		s := sources[l]
		slices.Sort(s)
		d.Clusters = append(d.Clusters, Cluster{Label: l, Nodes: n, Sources: s})
	}
	slices.SortFunc(d.Clusters, func(a, b Cluster) int { return strings.Compare(a.Label, b.Label) })
	return d
}

// probe returns the node count of each label that still exists. When DNS fails rather than
// answering "no such host", the label keeps the count it had before.
func (c *Catalog) probe(ctx context.Context, labels []string, old map[string]int) map[string]int {
	out := make(map[string]int)
	var mu sync.Mutex
	var wg sync.WaitGroup
	ch := make(chan string)
	for range probeWorkers {
		wg.Go(func() {
			for l := range ch {
				n, err := c.nodes(ctx, l)
				if err != nil {
					n = old[l]
				}
				if n > 0 {
					mu.Lock()
					out[l] = n
					mu.Unlock()
				}
			}
		})
	}
	for _, l := range labels {
		ch <- l
	}
	close(ch)
	wg.Wait()
	return out
}

// nodes counts a cluster's nodes. They run rr1, rr2, … with no gaps (rN is the same host), so
// it stops at the first missing one; 0 means rr1 is gone and so is the cluster.
func (c *Catalog) nodes(ctx context.Context, label string) (int, error) {
	for i := 1; i <= maxNode; i++ {
		ok, err := c.resolve(ctx, fmt.Sprintf("rr%d---sn-%s.googlevideo.com", i, label))
		if err != nil && i == 1 {
			return 0, err
		}
		if !ok {
			return i - 1, nil
		}
	}
	return maxNode, nil
}

// guess returns the labels of every site number from 1 to three past the highest live one,
// for each ISP and airport: Google numbers an ISP's caches at an airport in order.
func guess(live []string) []string {
	top := make(map[string]int)
	for _, l := range live {
		if m := offnetRE.FindStringSubmatch(decode(l)); m != nil {
			n, _ := strconv.Atoi(m[3])
			top[m[1]+"-"+m[2]] = max(top[m[1]+"-"+m[2]], min(n, maxSite))
		}
	}
	var out []string
	for k, n := range top {
		for i := 1; i <= n+3; i++ {
			out = append(out, encode(k+strconv.Itoa(i)))
		}
	}
	return out
}

func lookup(ctx context.Context, host string) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	// The trailing dot skips resolv.conf search domains: without it every missing name is
	// asked again under each one, which made a refresh about 20 times slower.
	_, err := net.DefaultResolver.LookupHost(ctx, host+".")
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) && dnsErr.IsNotFound {
		return false, nil
	}
	return err == nil, err
}

func fetchCRT(ctx context.Context) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, crtURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "url-recon")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return parseCRT(io.LimitReader(resp.Body, 64<<20))
}

// parseCRT pulls the sn- labels out of crt.name's one-name-per-line answer.
func parseCRT(r io.Reader) ([]string, error) {
	var out []string
	s := bufio.NewScanner(r)
	for s.Scan() {
		m := labelRE.FindStringSubmatch(strings.ToLower(strings.TrimSpace(s.Text())))
		if m != nil && len(m[1]) <= 40 {
			out = append(out, m[1])
		}
	}
	return out, s.Err()
}
