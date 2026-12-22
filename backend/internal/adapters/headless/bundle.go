// Bundle resolution and ESM-to-sandbox preparation for headless JavaScript skill execution.
package headless

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var (
	reLocalImport   = regexp.MustCompile(`(?m)^\s*import\s*\{[^}]*\}\s*from\s*["'](\./[^"']+)["']\s*;?\s*$`)
	reImportMetaURL = regexp.MustCompile(`\bimport\.meta\.url\b`)
	reImportMeta    = regexp.MustCompile(`\bimport\.meta\b`)
	reExportBraces  = regexp.MustCompile(`(?m)^\s*export\s+\{[^}]*\}\s*;?\s*$`)
	reExportDefault = regexp.MustCompile(`(?m)^\s*export\s+default\s+`)
	reExportDecl    = regexp.MustCompile(`(?m)^\s*export\s+((?:async\s+)?(?:function|const|let|var|class)\b)`)
)

// LoadHeadlessBundleFromDir reads dist/blueprint.js and recursively inlines local relative ESM chunk imports.
func LoadHeadlessBundleFromDir(dir string) (string, error) {
	absDir, err := filepath.Abs(dir)
	if err != nil {
		return "", fmt.Errorf("resolve bundle directory %q: %w", dir, err)
	}

	entryFile := contracts.BlueprintBundleFile(absDir)
	if entryFile == "" {
		entryFile = filepath.Join(absDir, "blueprint.js")
	}
	entryBytes, err := os.ReadFile(entryFile)
	if err != nil {
		return "", fmt.Errorf("read headless blueprint.js in %q: %w", dir, err)
	}
	entry := string(entryBytes)

	seen := make(map[string]struct{})
	var chunks []string

	var inlineImports func(code string) (string, error)
	inlineImports = func(code string) (string, error) {
		matches := reLocalImport.FindAllStringSubmatch(code, -1)
		for _, m := range matches {
			rel := m[1]
			if _, ok := seen[rel]; ok {
				continue
			}
			seen[rel] = struct{}{}

			chunkPath := filepath.Clean(filepath.Join(absDir, rel))
			relCheck, relErr := filepath.Rel(absDir, chunkPath)
			if relErr != nil || strings.HasPrefix(relCheck, "..") || filepath.IsAbs(relCheck) {
				return "", fmt.Errorf("local import %q escapes bundle directory %q", rel, dir)
			}

			chunkBytes, readErr := os.ReadFile(chunkPath)
			if readErr != nil {
				return "", fmt.Errorf("read bundle chunk %q: %w", rel, readErr)
			}
			resolvedChunk, recErr := inlineImports(string(chunkBytes))
			if recErr != nil {
				return "", recErr
			}
			chunks = append(chunks, resolvedChunk)
		}

		return reLocalImport.ReplaceAllString(code, ""), nil
	}

	strippedEntry, err := inlineImports(entry)
	if err != nil {
		return "", err
	}
	if len(chunks) > 0 {
		return strings.Join(chunks, "\n") + "\n" + strippedEntry, nil
	}
	return entry, nil
}

// PrepareModuleForSandbox converts a packed ESM bundle into a script executable inside the QuickJS global sandbox.
func PrepareModuleForSandbox(code string) string {
	out := reImportMetaURL.ReplaceAllString(code, `"http://program.local/blueprint.js"`)
	out = reImportMeta.ReplaceAllString(out, `({ url: "http://program.local/blueprint.js" })`)
	out = reExportBraces.ReplaceAllString(out, "")
	out = reExportDefault.ReplaceAllString(out, "")
	out = reExportDecl.ReplaceAllString(out, "$1")
	return out
}

func resolveEntryCode(spec contracts.HeadlessLaunchSpec) (string, error) {
	if spec.EntryBundleCode != "" {
		return spec.EntryBundleCode, nil
	}
	if spec.Skill.DistDir != "" {
		code, err := LoadHeadlessBundleFromDir(spec.Skill.DistDir)
		if err == nil {
			return code, nil
		}
		if spec.Skill.EntryPath == "" {
			return "", err
		}
	}
	if spec.Skill.EntryPath != "" {
		ext := strings.ToLower(filepath.Ext(spec.Skill.EntryPath))
		if ext == ".ts" || ext == ".tsx" {
			return "", fmt.Errorf(`skill %q has not built dist/blueprint.js yet (found TypeScript entry %q); build dist/ with your skill toolchain first`, spec.Skill.Name, spec.Skill.EntryPath)
		}
		raw, err := os.ReadFile(spec.Skill.EntryPath)
		if err != nil {
			return "", fmt.Errorf("read entry bundle %q: %w", spec.Skill.EntryPath, err)
		}
		return string(raw), nil
	}
	return "", fmt.Errorf("no headless entry bundle available for skill %q", spec.Skill.Name)
}
