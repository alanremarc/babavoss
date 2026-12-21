// Reads records stored in older shapes: ids under "pageId", the audit kind "page", and host calls logged as allow/deny.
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

// UnmarshalJSON accepts an audit event written under either id name, either lifecycle kind, and either host call shape.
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
	if e.Kind == AuditKindSyscall && e.Outcome == "" {
		var old struct {
			Decision string `json:"decision"`
		}
		_ = json.Unmarshal(data, &old)
		e.Outcome = CallOK
		if old.Decision == "deny" {
			e.Outcome = CallFailed
			e.Code = E_CAPABILITY_DENIED
		}
	}

	return nil
}
