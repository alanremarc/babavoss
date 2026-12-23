// Reads a built program and turns it from an ES module into a script a VM can run.
package vm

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

// ReadProgram reads blueprint.js from a dist or code folder and recursively inlines local relative ESM chunk imports.
func (*QuickJS) ReadProgram(dir string) (string, error) {
	absDir, err := filepath.Abs(dir)
	if err != nil {
		return "", fmt.Errorf("resolve bundle directory %q: %w", dir, err)
	}

	entryBytes, err := os.ReadFile(filepath.Join(absDir, contracts.BlueprintBundleName))
	if err != nil {
		return "", fmt.Errorf("read %s in %q: %w", contracts.BlueprintBundleName, dir, err)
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

// prepareModuleForSandbox converts a built ES module into a script executable inside the QuickJS global sandbox.
func prepareModuleForSandbox(code string) string {
	out := reImportMetaURL.ReplaceAllString(code, `"http://program.local/blueprint.js"`)
	out = reImportMeta.ReplaceAllString(out, `({ url: "http://program.local/blueprint.js" })`)
	out = reExportBraces.ReplaceAllString(out, "")
	out = reExportDefault.ReplaceAllString(out, "")
	out = reExportDecl.ReplaceAllString(out, "$1")
	return out
}
