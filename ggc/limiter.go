package ggc

import (
	"sync"
	"time"
)

// Limiter allows up to n calls per key in each fixed time window.
type Limiter struct {
	mu     sync.Mutex
	n      int
	window time.Duration
	hits   map[string]*bucket
}

type bucket struct {
	start time.Time
	count int
}

func NewLimiter(n int, window time.Duration) *Limiter {
	return &Limiter{n: n, window: window, hits: make(map[string]*bucket)}
}

// Allow reports whether key may make another call now, and counts it if so.
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()
	b := l.hits[key]
	if b == nil || now.Sub(b.start) >= l.window {
		if len(l.hits) >= 10000 {
			l.prune(now)
		}
		l.hits[key] = &bucket{start: now, count: 1}
		return true
	}
	if b.count >= l.n {
		return false
	}
	b.count++
	return true
}

// prune drops buckets whose window has ended, so the map does not grow forever.
func (l *Limiter) prune(now time.Time) {
	for k, b := range l.hits {
		if now.Sub(b.start) >= l.window {
			delete(l.hits, k)
		}
	}
}
