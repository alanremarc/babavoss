// Reads records stored in older words: ids under "taskId" or "pageId", homes under "projectDir", and actions under "handle".
package contracts

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// BlueprintManifestFile finds a skill's manifest, or returns "". Skills written before blueprints name it surface.json.
func BlueprintManifestFile(skillDir string) string {
	return firstRegularFile(skillDir, "blueprint.json", "surface.json")
}

// BlueprintBundleFile finds the built program in a skill's dist folder, or returns "". Older builds name it surface.js.
func BlueprintBundleFile(distDir string) string {
	return firstRegularFile(distDir, "blueprint.js", "surface.js")
}

func firstRegularFile(dir string, names ...string) string {
	for _, name := range names {
		file := filepath.Join(dir, name)
		if info, err := os.Stat(file); err == nil && info.Mode().IsRegular() {
			return file
		}
	}

	return ""
}

// UnmarshalJSON accepts a view from a bundle that still calls its actions "handles".
func (v *ViewSnapshot) UnmarshalJSON(data []byte) error {
	type plain ViewSnapshot
	if err := json.Unmarshal(data, (*plain)(v)); err != nil {
		return err
	}
	if v.Actions == nil {
		var old struct {
			Handles []ActionDescriptor `json:"handles"`
		}
		_ = json.Unmarshal(data, &old)
		v.Actions = old.Handles
	}

	return nil
}

// legacyRecord holds every older name a stored record may use.
type legacyRecord struct {
	TaskID     string `json:"taskId"`
	PageID     string `json:"pageId"`
	ProjectDir string `json:"projectDir"`
	Handle     string `json:"handle"`
	Decision   string `json:"decision"`
}

func readLegacy(data []byte) legacyRecord {
	var old legacyRecord
	_ = json.Unmarshal(data, &old)

	return old
}

func (l legacyRecord) id() string {
	if l.TaskID != "" {
		return l.TaskID
	}

	return l.PageID
}

func fill(field *string, old string) {
	if *field == "" {
		*field = old
	}
}

// UnmarshalJSON accepts a saved state written under older names.
func (e *SaveEnvelope) UnmarshalJSON(data []byte) error {
	type plain SaveEnvelope
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	old := readLegacy(data)
	fill(&e.BabaID, old.id())
	fill(&e.HomeDir, old.ProjectDir)

	return nil
}

// UnmarshalJSON accepts an open baba recorded under older names.
func (e *OpenBabaRecord) UnmarshalJSON(data []byte) error {
	type plain OpenBabaRecord
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	old := readLegacy(data)
	fill(&e.BabaID, old.id())
	fill(&e.HomeDir, old.ProjectDir)

	return nil
}

// UnmarshalJSON accepts a journal entry written under older names.
func (e *JournalEntry) UnmarshalJSON(data []byte) error {
	type plain JournalEntry
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	old := readLegacy(data)
	fill(&e.BabaID, old.id())
	fill(&e.HomeDir, old.ProjectDir)

	return nil
}

// UnmarshalJSON accepts an audit event written under older names and either host call shape.
func (e *AuditEvent) UnmarshalJSON(data []byte) error {
	type plain AuditEvent
	if err := json.Unmarshal(data, (*plain)(e)); err != nil {
		return err
	}
	old := readLegacy(data)
	fill(&e.BabaID, old.id())
	fill(&e.HomeDir, old.ProjectDir)
	fill(&e.Action, old.Handle)
	if e.Kind == "page" || e.Kind == "task" {
		e.Kind = AuditKindBaba
	}
	if e.Scope == "project" {
		e.Scope = "home"
	}
	if e.Kind == AuditKindSyscall && e.Outcome == "" {
		e.Outcome = CallOK
		if old.Decision == "deny" {
			e.Outcome = CallFailed
			e.Code = E_CAPABILITY_DENIED
		}
	}

	return nil
}
