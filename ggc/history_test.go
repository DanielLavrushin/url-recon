package ggc

import (
	"path/filepath"
	"testing"
)

func TestRecord(t *testing.T) {
	path := filepath.Join(t.TempDir(), "h.json")
	h := Open(path)

	for _, bad := range []string{"", "example.com", "rr1---sn-x.example.com", "rr1---sn-ab_c.googlevideo.com", "rr1---sn--a.googlevideo.com", "rr1---sn-x.youtube.com"} {
		if err := h.Record(bad); err != ErrInvalidHost {
			t.Errorf("Record(%q) = %v, want ErrInvalidHost", bad, err)
		}
	}
	for _, ok := range []string{"rr6---sn-8ph2xajvh-n8vs.googlevideo.com", "R3.sn-8ph2xajvh-n8vs.googlevideo.com.", "rr6---sn-8ph2xajvh-n8vs.c.youtube.com"} {
		if err := h.Record(ok); err != nil {
			t.Fatalf("Record(%q) = %v", ok, err)
		}
	}

	list := Open(path).List() // reload from disk to check persistence
	if len(list) != 1 {
		t.Fatalf("got %d entries, want 1", len(list))
	}
	e := list[0]
	if e.Label != "8ph2xajvh-n8vs" || e.Count != 3 || len(e.Nodes) != 2 || e.Nodes[0] != "r3" || e.Nodes[1] != "rr6" {
		t.Errorf("unexpected entry %+v", e)
	}
}

func TestNormalize(t *testing.T) {
	got, err := Normalize(" R3.sn-8ph2xajvh-n8vs.googlevideo.com. ")
	if err != nil || got != "r3---sn-8ph2xajvh-n8vs.googlevideo.com" {
		t.Errorf("Normalize = %q, %v", got, err)
	}
	if _, err := Normalize("example.com"); err != ErrInvalidHost {
		t.Errorf("Normalize(example.com) = %v, want ErrInvalidHost", err)
	}
}
