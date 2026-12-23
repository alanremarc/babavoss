// Tests for the origin a request is for, and for slugs.
package core

import (
	"testing"
)

func TestParseHostHeaderAndSlug(t *testing.T) {
	if !IsValidSlug("p-a1b2") || IsValidSlug("Bad_Slug") || IsValidSlug("-lead") {
		t.Fatalf("unexpected IsValidSlug behavior")
	}

	cases := []struct {
		header string
		want   ParsedHostRoute
	}{
		{"", ParsedHostRoute{Kind: HostRouteStudio}},
		{"localhost:7777", ParsedHostRoute{Kind: HostRouteStudio}},
		{"127.0.0.1:7777", ParsedHostRoute{Kind: HostRouteStudio}},
		{"[::1]:7777", ParsedHostRoute{Kind: HostRouteStudio}},
		{"board.p-a1b2.localhost:7777", ParsedHostRoute{Kind: HostRouteBaba, Skill: "board", BabaID: "p-a1b2"}},
		{"BOARD.P-A1B2.LOCALHOST:7777", ParsedHostRoute{Kind: HostRouteBaba, Skill: "board", BabaID: "p-a1b2"}},
		{"a.b.c.localhost:7777", ParsedHostRoute{Kind: HostRouteInvalid, Host: "a.b.c.localhost"}},
		{"example.com:80", ParsedHostRoute{Kind: HostRouteInvalid, Host: "example.com"}},
	}

	for _, tc := range cases {
		got := ParseHostHeader(tc.header)
		if got != tc.want {
			t.Errorf("ParseHostHeader(%q) = %+v, want %+v", tc.header, got, tc.want)
		}
	}
}
