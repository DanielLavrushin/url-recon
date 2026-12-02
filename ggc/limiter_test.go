package ggc

import (
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	l := NewLimiter(2, 50*time.Millisecond)
	if !l.Allow("a") || !l.Allow("a") {
		t.Fatal("first two calls should pass")
	}
	if l.Allow("a") {
		t.Fatal("third call in the window should be refused")
	}
	if !l.Allow("b") {
		t.Fatal("another key has its own budget")
	}
	time.Sleep(60 * time.Millisecond)
	if !l.Allow("a") {
		t.Fatal("a new window should reset the budget")
	}
}
