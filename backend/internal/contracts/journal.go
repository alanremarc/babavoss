// Agent journal contracts: free-text testimony about a skill, anchored by the daemon to the trouble that preceded it.
package contracts

const (
	// MaxJournalTextRunes caps a single entry so the journal stays a list of one-line testimonies.
	MaxJournalTextRunes = 600
	// MaxJournalEntries caps one journal file; the oldest entries fall off first.
	MaxJournalEntries = 500
)

// JournalAnchor points at the audited trouble an entry was written after.
type JournalAnchor struct {
	TS      string         `json:"ts"`
	Kind    AuditEventKind `json:"kind"`
	Target  string         `json:"target"`
	Outcome string         `json:"outcome"`
	Reason  string         `json:"reason,omitempty"`
}

// JournalEntry is one line of testimony. The author writes Text; the daemon stamps everything else.
type JournalEntry struct {
	TS           string         `json:"ts"`
	Skill        string         `json:"skill"`
	Text         string         `json:"text"`
	Actor        AuditActor     `json:"actor"`
	TaskID       string         `json:"taskId,omitempty"`
	Gen          int            `json:"gen,omitempty"`
	BundleSha256 string         `json:"bundleSha256,omitempty"`
	After        *JournalAnchor `json:"after,omitempty"`
	// Stale is derived on read, never stored: the skill has been rebuilt since this entry was written.
	Stale bool `json:"stale,omitempty"`
}

// JournalFile is the on-disk shape of journal.local.json / journal.json.
type JournalFile struct {
	SchemaVersion int            `json:"schemaVersion"`
	Entries       []JournalEntry `json:"entries"`
}

// ApiJournalWriteRequest is sent to POST /__api/journal. Target is a taskId or a skill name.
type ApiJournalWriteRequest struct {
	Target     string `json:"target"`
	Text       string `json:"text"`
	ProjectDir string `json:"projectDir,omitempty"`
}

// ApiJournalWriteResponse is returned by POST /__api/journal.
type ApiJournalWriteResponse struct {
	OK    bool         `json:"ok"`
	Entry JournalEntry `json:"entry"`
	File  string       `json:"file"`
}

// ApiJournalResponse is returned by GET /__api/journal.
type ApiJournalResponse struct {
	Target  string         `json:"target,omitempty"`
	File    string         `json:"file"`
	Entries []JournalEntry `json:"entries"`
}
