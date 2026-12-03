package ggc

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestCipher(t *testing.T) {
	if got := decode("8ph2xajvh-n8vs"); got != "vimpelcom-svo3" {
		t.Errorf("decode = %q", got)
	}
	if got := encode("vimpelcom-svo3"); got != "8ph2xajvh-n8vs" {
		t.Errorf("encode = %q", got)
	}
}

func TestParseCRT(t *testing.T) {
	in := strings.Join([]string{
		"googlevideo.com",
		"v1.lscache2.googlevideo.com",
		"rr6---sn-8ph2xajvh-n8vs.googlevideo.com",
		"R3.SN-Q4FLRNEZ.googlevideo.com",
		"sn-aj4g55-52.googlevideo.com",
		"rr1---sn-x.c.youtube.com",
		"rr1---sn-ab_c.googlevideo.com",
	}, "\n")
	got, err := parseCRT(strings.NewReader(in))
	if want := []string{"8ph2xajvh-n8vs", "q4flrnez", "aj4g55-52"}; err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("parseCRT = %v, %v; want %v", got, err, want)
	}
}

func TestRefresh(t *testing.T) {
	host := func(name string, node int) string {
		return fmt.Sprintf("rr%d---sn-%s.googlevideo.com", node, encode(name))
	}
	exists := map[string]bool{}
	for name, n := range map[string]int{"vimpelcom-svo3": 3, "vimpelcom-svo5": 2, "comstar-svo7": 1} {
		for i := 1; i <= n; i++ {
			exists[host(name, i)] = true
		}
	}
	flaky := host("tdc-cph5", 1)

	c := OpenCatalog(filepath.Join(t.TempDir(), "c.json"))
	c.resolve = func(_ context.Context, h string) (bool, error) {
		if h == flaky {
			return false, errors.New("timeout")
		}
		return exists[h], nil
	}
	c.set(catalogData{Clusters: []Cluster{
		{Label: encode("tdc-cph5"), Nodes: 4, Sources: []string{"crt"}}, // DNS fails: keeps its count
		{Label: encode("fra16s66"), Nodes: 2, Sources: []string{"crt"}}, // now gone
	}})

	crt := []string{encode("vimpelcom-svo3"), encode("vimpelcom-svo1"), encode("rostelecom-cek2")}
	d := c.refresh(context.Background(), crt, []Entry{{Label: encode("comstar-svo7")}})

	got := map[string]Cluster{}
	for _, cl := range d.Clusters {
		got[decode(cl.Label)] = Cluster{Nodes: cl.Nodes, Sources: cl.Sources}
	}
	want := map[string]Cluster{
		"vimpelcom-svo3": {Nodes: 3, Sources: []string{"crt"}},
		"vimpelcom-svo5": {Nodes: 2, Sources: []string{"guess"}}, // svo3 is live, so svo1..svo6 were tried
		"comstar-svo7":   {Nodes: 1, Sources: []string{"user"}},
		"tdc-cph5":       {Nodes: 4, Sources: []string{"crt"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("refresh =\n%v\nwant\n%v", got, want)
	}

	// What Run saves is what a reload serves, plain and gzipped.
	js := c.set(d)
	if err := writeAtomic(c.path, js); err != nil {
		t.Fatal(err)
	}
	plain, gz := OpenCatalog(c.path).JSON()
	zr, err := gzip.NewReader(bytes.NewReader(gz))
	if err != nil {
		t.Fatal(err)
	}
	unzipped, _ := io.ReadAll(zr)
	if !bytes.Equal(plain, js) || !bytes.Equal(unzipped, js) {
		t.Errorf("reloaded JSON differs:\n%s\n%s", plain, js)
	}
}
