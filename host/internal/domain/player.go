// Addressable browser applications and personal records.
package domain

import "encoding/json"

type NamedView struct {
	Title string `json:"title"`
	Query string `json:"query"`
}

type Baba struct {
	Views    []NamedView `json:"views,omitempty"`
	ID       string      `json:"id"`
	Title    string      `json:"title"`
	Detail   string      `json:"detail"`
	Project  string      `json:"project,omitempty"`
	Folder   string      `json:"folder"`
	Observer bool        `json:"observer"`
}

type Entry struct {
	URL   string `json:"url"`
	Title string `json:"title"`
}

type Signal struct {
	Key    string `json:"key"`
	Reason string `json:"reason"`
	URL    string `json:"url"`
}

type Observation struct {
	Title     string   `json:"title"`
	Attention []Signal `json:"attention"`
}

type Request struct {
	Entry
	Previous string          `json:"previous,omitempty"`
	Op       string          `json:"op"`
	Name     string          `json:"name"`
	Value    json.RawMessage `json:"value"`
}
