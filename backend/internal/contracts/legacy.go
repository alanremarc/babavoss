// Reads records stored before pages were renamed to tasks: the id under "pageId" and the audit kind "page".
package contracts

import "encoding/json"

// legacyAuditKindPage is the audit event kind written before the rename; it reads as AuditKindTask.
const legacyAuditKindPage AuditEventKind = "page"

func legacyTaskID(data []byte) string {
	var old struct {
		PageID string `json:"pageId"`
	}
	_ = json.Unmarshal(data, &old)

	return old.PageID
}

// UnmarshalJSON accepts a checkpoint written under either id name.
func (e *SaveEnvelope) UnmarshalJSON(data []byte) error {
	type plain SaveEnvelope
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	if e.TaskID == "" {
		e.TaskID = legacyTaskID(data)
	}

	return nil
}

// UnmarshalJSON accepts snapshot metadata written under either id name.
func (m *TaskSnapshotMeta) UnmarshalJSON(data []byte) error {
	type plain TaskSnapshotMeta
	if err := json.Unmarshal(data, (*plain)(m)); err != nil {
		return err
	}
	if m.TaskID == "" {
		m.TaskID = legacyTaskID(data)
	}

	return nil
}

// UnmarshalJSON accepts a journal entry written under either id name.
func (e *JournalEntry) UnmarshalJSON(data []byte) error {
	type plain JournalEntry
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	if e.TaskID == "" {
		e.TaskID = legacyTaskID(data)
	}

	return nil
}

// UnmarshalJSON accepts an audit event written under either id name and either lifecycle kind.
func (e *AuditEvent) UnmarshalJSON(data []byte) error {
	type plain AuditEvent
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	if e.TaskID == "" {
		e.TaskID = legacyTaskID(data)
	}
	if e.Kind == legacyAuditKindPage {
		e.Kind = AuditKindTask
	}

	return nil
}
