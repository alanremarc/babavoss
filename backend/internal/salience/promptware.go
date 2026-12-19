// Read-only filesystem scanner for Agent Skills (SKILL.md + references/*.md) feeding the Salience GFM microscope.
package salience

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
)

const maxDocBytes = 256 * 1024

// PromptwareScope selects which skill roots are scanned.
type PromptwareScope string

const (
	ScopeAll     PromptwareScope = "all"
	ScopeProject PromptwareScope = "project"
	ScopeHome    PromptwareScope = "home"
)

func isInside(root, target string) bool {
	if target == root {
		return true
	}
	if root == string(filepath.Separator) {
		return strings.HasPrefix(target, root)
	}
	return strings.HasPrefix(target, root+string(filepath.Separator))
}

func readSafeDoc(realRoot, absFile, relLabel string) (*PromptDoc, bool) {
	realFile, err := filepath.EvalSymlinks(absFile)
	if err != nil {
		return nil, false
	}
	realFile = filepath.Clean(realFile)
	if !isInside(realRoot, realFile) {
		return nil, false
	}
	info, err := os.Stat(realFile)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxDocBytes {
		return nil, false
	}
	data, err := os.ReadFile(realFile)
	if err != nil {
		return nil, false
	}
	text := string(data)
	return &PromptDoc{
		File:  relLabel,
		Lines: CountLines(text),
		Text:  text,
	}, true
}

func readReferencePromptDocs(realRoot string) []PromptDoc {
	docs := []PromptDoc{}
	refsDir := filepath.Join(realRoot, "references")
	if entries, err := os.ReadDir(refsDir); err == nil {
		mdEntries := make([]os.DirEntry, 0, len(entries))
		for _, entry := range entries {
			mode := entry.Type()
			if (mode.IsRegular() || mode&os.ModeSymlink != 0) && strings.HasSuffix(strings.ToLower(entry.Name()), ".md") {
				mdEntries = append(mdEntries, entry)
			}
		}
		sort.Slice(mdEntries, func(i, j int) bool {
			return compareNames(mdEntries[i].Name(), mdEntries[j].Name()) < 0
		})
		for _, entry := range mdEntries {
			if doc, ok := readSafeDoc(realRoot, filepath.Join(refsDir, entry.Name()), "references/"+entry.Name()); ok {
				docs = append(docs, *doc)
			}
		}
	}
	return docs
}

func resolveSkillDirRoot(skillDir string) (string, bool) {
	realRoot, err := filepath.EvalSymlinks(skillDir)
	if err != nil {
		return "", false
	}
	realRoot = filepath.Clean(realRoot)
	info, err := os.Stat(realRoot)
	if err != nil || !info.IsDir() {
		return "", false
	}
	return realRoot, true
}

// ReadSkillPromptDocs reads SKILL.md and any references/*.md safely inside skillDir.
func ReadSkillPromptDocs(skillDir string) []PromptDoc {
	realRoot, ok := resolveSkillDirRoot(skillDir)
	if !ok {
		return []PromptDoc{}
	}

	docs := []PromptDoc{}
	if rootDoc, ok := readSafeDoc(realRoot, filepath.Join(realRoot, "SKILL.md"), "SKILL.md"); ok {
		docs = append(docs, *rootDoc)
	}
	docs = append(docs, readReferencePromptDocs(realRoot)...)
	return docs
}

func firstHeading(text string) string {
	body := frontmatterRE.ReplaceAllString(text, "")
	inFence := false
	for _, raw := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(raw)
		if fenceMarkRE.MatchString(line) {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}
		if m := h1RE.FindStringSubmatch(line); m != nil {
			return strings.TrimSpace(m[1])
		}
	}
	return ""
}

type scanRoot struct {
	dir  string
	home bool
}

// ScanPromptwareSkills scans project and/or home skill roots in precedence order,
// returning a map keyed by normalized skill slug.
func ScanPromptwareSkills(projectDir, extraHomeDir string, scope PromptwareScope) map[string]AnalyzedSkill {
	if scope == "" {
		scope = ScopeAll
	}
	absProject, err := filepath.Abs(projectDir)
	if err != nil {
		absProject = filepath.Clean(projectDir)
	}

	roots := []scanRoot{}
	if scope == ScopeAll || scope == ScopeProject {
		roots = append(roots,
			scanRoot{dir: filepath.Join(absProject, ".agents", "skills"), home: false},
			scanRoot{dir: filepath.Join(absProject, ".claude", "skills"), home: false},
			scanRoot{dir: filepath.Join(absProject, "skills"), home: false},
		)
	}

	homeDir, _ := os.UserHomeDir()
	if scope == ScopeAll || scope == ScopeHome {
		if extraHomeDir != "" {
			roots = append(roots, scanRoot{dir: extraHomeDir, home: true})
		}
		if homeDir != "" {
			roots = append(roots,
				scanRoot{dir: filepath.Join(homeDir, ".agents", "skills"), home: true},
				scanRoot{dir: filepath.Join(homeDir, ".claude", "skills"), home: true},
			)
		}
	}

	found := make(map[string]AnalyzedSkill)
	seenCanonicalDirs := make(map[string]struct{})

	for _, root := range roots {
		entries, err := os.ReadDir(root.dir)
		if err != nil {
			continue
		}
		sort.Slice(entries, func(i, j int) bool {
			return compareNames(entries[i].Name(), entries[j].Name()) < 0
		})

		for _, entry := range entries {
			if !entry.IsDir() && entry.Type()&os.ModeSymlink == 0 {
				continue
			}
			candidateDir := filepath.Join(root.dir, entry.Name())
			realRoot, ok := resolveSkillDirRoot(candidateDir)
			if !ok {
				continue
			}
			if _, seen := seenCanonicalDirs[realRoot]; seen {
				continue
			}
			seenCanonicalDirs[realRoot] = struct{}{}

			rootDoc, hasRootDoc := readSafeDoc(realRoot, filepath.Join(realRoot, "SKILL.md"), "SKILL.md")
			var docs []PromptDoc
			if hasRootDoc {
				docs = []PromptDoc{*rootDoc}
			} else {
				docs = readReferencePromptDocs(realRoot)
			}
			if len(docs) == 0 {
				continue
			}

			rootText := docs[0].Text
			fm := ParseFrontmatter(rootText)
			rawSlug := fm.Name
			if rawSlug == "" {
				rawSlug = entry.Name()
			}
			slug := ToSlug(rawSlug)
			if slug == "" {
				slug = ToSlug(entry.Name())
			}
			if slug == "" {
				continue
			}
			if _, exists := found[slug]; exists {
				continue
			}
			if hasRootDoc {
				docs = append(docs, readReferencePromptDocs(realRoot)...)
			}

			title := firstHeading(rootText)
			if title == "" {
				title = DisplayTitle(slug)
			}
			_, babaErr := os.Stat(filepath.Join(candidateDir, "surface.json"))
			hasBaba := babaErr == nil

			var relPath string
			if root.home {
				if homeDir != "" {
					relPath = strings.Replace(candidateDir, homeDir, "~", 1)
				} else {
					relPath = candidateDir
				}
			} else {
				rel, relErr := filepath.Rel(absProject, candidateDir)
				if relErr != nil || rel == "" {
					relPath = "."
				} else {
					relPath = filepath.ToSlash(rel)
				}
			}

			analyzed := AnalyzePromptSkill(AnalyzeSkillInput{
				Slug:    slug,
				Title:   title,
				Path:    relPath,
				Home:    root.home,
				HasBaba: hasBaba,
				Files:   docs,
			})
			found[slug] = analyzed
		}
	}

	return found
}

// ListPromptwareWorkspace builds the Level 1 workspace payload for GET /__api/promptware.
func ListPromptwareWorkspace(projectDir, extraHomeDir string, scope PromptwareScope) SkillsView {
	if scope == "" {
		scope = ScopeAll
	}
	scanned := ScanPromptwareSkills(projectDir, extraHomeDir, scope)
	skills := make([]SkillSummary, 0, len(scanned))
	for _, a := range scanned {
		skills = append(skills, a.Summary)
	}
	sort.Slice(skills, func(i, j int) bool {
		if skills[i].Home != skills[j].Home {
			return !skills[i].Home
		}
		return compareNames(skills[i].Slug, skills[j].Slug) < 0
	})

	title := "Skills"
	project := "workspace"
	if scope == ScopeHome {
		title = "User skills"
		project = "~"
	} else {
		absProject, err := filepath.Abs(projectDir)
		if err != nil {
			absProject = filepath.Clean(projectDir)
		}
		base := filepath.Base(absProject)
		if base != "" && base != "." && base != string(filepath.Separator) {
			project = base
		}
	}

	return SkillsView{
		Title:   title,
		How:     "Zoom into any skill to inspect its Salience GFM framings, cues, leaps, taste axes, and source.",
		Project: project,
		Skills:  skills,
	}
}

// GetPromptwareSkillDetail returns the Level 2+ detail payload for GET /__api/promptware/:slug,
// or nil if the skill does not exist in scope.
func GetPromptwareSkillDetail(projectDir, slug, extraHomeDir string, scope PromptwareScope) *SkillDetailView {
	if scope == "" {
		scope = ScopeAll
	}
	scanned := ScanPromptwareSkills(projectDir, extraHomeDir, scope)
	analyzed, ok := scanned[slug]
	if !ok && slug == "babavoss" && scope == ScopeProject {
		homeScanned := ScanPromptwareSkills(projectDir, extraHomeDir, ScopeHome)
		analyzed, ok = homeScanned[slug]
	}
	if !ok {
		return nil
	}
	detail := analyzed.Detail
	return &detail
}
