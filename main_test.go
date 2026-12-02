package main

import (
	"net/http/httptest"
	"testing"
)

func TestGetVisitorIP(t *testing.T) {
	cases := []struct {
		name   string
		trust  bool
		remote string
		xri    string
		xff    string
		want   string
	}{
		{"proxy off ignores headers", false, "127.0.0.1:5000", "203.0.113.9", "", "127.0.0.1"},
		{"nginx real ip", true, "127.0.0.1:5000", "203.0.113.9", "1.2.3.4, 203.0.113.9", "203.0.113.9"},
		{"spoofed xff left entry ignored", true, "127.0.0.1:5000", "", "6.6.6.6, 203.0.113.9", "203.0.113.9"},
		{"ipv6 loopback proxy", true, "[::1]:5000", "2001:db8::1", "", "2001:db8::1"},
		{"direct client cannot spoof", true, "198.51.100.7:5000", "6.6.6.6", "6.6.6.6", "198.51.100.7"},
		{"bad header falls back", true, "127.0.0.1:5000", "not-an-ip", "", "127.0.0.1"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			old := trustProxy
			trustProxy = c.trust
			defer func() { trustProxy = old }()

			r := httptest.NewRequest("GET", "/", nil)
			r.RemoteAddr = c.remote
			if c.xri != "" {
				r.Header.Set("X-Real-IP", c.xri)
			}
			if c.xff != "" {
				r.Header.Set("X-Forwarded-For", c.xff)
			}
			if got := getVisitorIP(r); got != c.want {
				t.Errorf("got %q, want %q", got, c.want)
			}
		})
	}
}
