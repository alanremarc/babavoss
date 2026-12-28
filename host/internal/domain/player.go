// Addressable browser applications and personal records.
package domain

import "encoding/json"

type Baba struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	Observer bool   `json:"observer"`
}

type Entry struct {
	URL        string `json:"url"`
	Title      string `json:"title"`
	Collection string `json:"collection,omitempty"`
	Thread     string `json:"thread,omitempty"`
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
	Op      string          `json:"op"`
	Name    string          `json:"name"`
	Value   json.RawMessage `json:"value"`
	Message string          `json:"message"`
}

type Thread struct {
	ID      string `json:"threadId"`
	Title   string `json:"title"`
	Status  string `json:"status"`
	Link    string `json:"link"`
	Waiting bool   `json:"waitingForInput"`
}
