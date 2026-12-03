// Package ggc keeps file-backed lists of googlevideo cache clusters: the ones users have
// decoded (History) and a daily DNS-checked catalog of every known one (Catalog).
package ggc

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	maxEntries = 5000 // cap so the file stays small even if someone floods the endpoint
	maxNodes   = 64
)

var hostRE = regexp.MustCompile(`^(r{1,2}\d{1,3})(?:---|\.)sn-([a-z0-9]+(?:-[a-z0-9]+)*)\.(?:googlevideo\.com|c\.youtube\.com)$`)

var ErrInvalidHost = errors.New("not a googlevideo cache host")

// Entry is one cache cluster, keyed by its encoded sn- label. Decoding happens in the UI.
type Entry struct {
	Label     string    `json:"label"`
	Nodes     []string  `json:"nodes"`
	Count     int       `json:"count"`
	FirstSeen time.Time `json:"first_seen"`
	LastSeen  time.Time `json:"last_seen"`
}

type History struct {
	mu      sync.Mutex
	path    string
	entries map[string]*Entry
}

// Open loads the history file at path; a missing file starts an empty history.
func Open(path string) *History {
	h := &History{path: path, entries: make(map[string]*Entry)}
	data, err := os.ReadFile(path)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("GGC history: failed to read %s: %v", path, err)
		}
		return h
	}
	if err := json.Unmarshal(data, &h.entries); err != nil {
		log.Printf("GGC history: failed to parse %s: %v", path, err)
		h.entries = make(map[string]*Entry)
	}
	return h
}

// Normalize validates host (googlevideo.com or c.youtube.com) and returns it in the
// canonical rrN---sn-label.googlevideo.com form.
func Normalize(host string) (string, error) {
	node, label, err := split(host)
	if err != nil {
		return "", err
	}
	return node + "---sn-" + label + ".googlevideo.com", nil
}

func split(host string) (node, label string, err error) {
	host = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
	m := hostRE.FindStringSubmatch(host)
	if m == nil || len(m[2]) > 40 {
		return "", "", ErrInvalidHost
	}
	return m[1], m[2], nil
}

// Record validates host and adds it to the history.
func (h *History) Record(host string) error {
	node, label, err := split(host)
	if err != nil {
		return err
	}

	h.mu.Lock()
	defer h.mu.Unlock()

	now := time.Now().UTC()
	e, ok := h.entries[label]
	if !ok {
		if len(h.entries) >= maxEntries {
			h.evictOldest()
		}
		e = &Entry{Label: label, FirstSeen: now}
		h.entries[label] = e
	}
	if !slices.Contains(e.Nodes, node) && len(e.Nodes) < maxNodes {
		e.Nodes = append(e.Nodes, node)
		sort.Strings(e.Nodes)
	}
	e.Count++
	e.LastSeen = now
	h.save()
	return nil
}

// List returns all entries, most recently seen first.
func (h *History) List() []Entry {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make([]Entry, 0, len(h.entries))
	for _, e := range h.entries {
		c := *e
		c.Nodes = slices.Clone(e.Nodes)
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].LastSeen.After(out[j].LastSeen) })
	return out
}

func (h *History) evictOldest() {
	var oldest *Entry
	for _, e := range h.entries {
		if oldest == nil || e.LastSeen.Before(oldest.LastSeen) {
			oldest = e
		}
	}
	if oldest != nil {
		delete(h.entries, oldest.Label)
	}
}

func (h *History) save() {
	data, err := json.MarshalIndent(h.entries, "", "  ")
	if err != nil {
		log.Printf("GGC history: failed to marshal: %v", err)
		return
	}
	if err := writeAtomic(h.path, data); err != nil {
		log.Printf("GGC history: %v", err)
	}
}

// writeAtomic writes a tmp file then renames it, like the scan cache.
func writeAtomic(path string, data []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0644); err != nil {
		return fmt.Errorf("failed to write %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("failed to rename %s -> %s: %w", tmp, path, err)
	}
	return nil
}
