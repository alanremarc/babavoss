// Pure rules for blueprint state: where its file lies, how it is written, what its version is, and how its host calls are named.
package core

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// BlueprintStatePath is where a skill's blueprint state lies in every home, relative to the home.
func BlueprintStatePath(skill string) string {
	return ".baba/blueprints/" + skill + ".json"
}

// BlueprintStateVersion names the content of a blueprint state file. A missing file has no version.
func BlueprintStateVersion(content []byte) string {
	if content == nil {
		return ""
	}
	sum := sha256.Sum256(content)
	return hex.EncodeToString(sum[:8])
}

// FormatBlueprintState writes a state the way git diffs read best: keys sorted, one value per line, a newline at the end.
func FormatBlueprintState(state any) ([]byte, error) {
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(state); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// ParseBlueprintState reads a blueprint state file. Its error names the file and the line a person has to repair.
func ParseBlueprintState(path string, content []byte) (contracts.BlueprintState, error) {
	out := contracts.BlueprintState{Version: BlueprintStateVersion(content)}
	if content == nil {
		return out, nil
	}
	err := json.Unmarshal(content, &out.State)
	if err == nil {
		return out, nil
	}
	problem := fmt.Sprintf("is not valid JSON: %v", err)
	var syntax *json.SyntaxError
	if errors.As(err, &syntax) {
		line := 1 + bytes.Count(content[:min(int(syntax.Offset), len(content))], []byte("\n"))
		problem = fmt.Sprintf("is not valid JSON at line %d: %v", line, err)
	}
	if bytes.Contains(append([]byte("\n"), content...), []byte("\n<<<<<<< ")) {
		problem = "holds an unresolved git conflict"
	}
	return contracts.BlueprintState{}, contracts.HostErrorShape{
		Code:    contracts.E_BROKEN_STATE,
		Message: fmt.Sprintf("%s %s. It is left as it is: repair the file, then read again.", path, problem),
	}
}

// blueprintCallName is the voss's own name for a call on blueprint state. It reports false for every other call.
func blueprintCallName(call contracts.HostCallName) (contracts.NamedCall, bool) {
	switch call {
	case contracts.CallBlueprintRead:
		return contracts.NamedCall{Call: call, Label: "Read blueprint state", Kind: contracts.CallKindRead}, true
	case contracts.CallBlueprintWatch:
		return contracts.NamedCall{Call: call, Label: "Watch blueprint state", Kind: contracts.CallKindRead}, true
	case contracts.CallBlueprintWrite:
		return contracts.NamedCall{Call: call, Label: "Change blueprint state", Kind: contracts.CallKindChange}, true
	default:
		return contracts.NamedCall{}, false
	}
}

// SkippedInBuild says whether a file or folder of a dist folder is no part of the program.
func SkippedInBuild(name string) bool {
	return name == "node_modules" || name == ".git"
}
