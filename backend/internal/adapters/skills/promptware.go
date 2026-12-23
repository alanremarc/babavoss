// The promptware of a home and of the person: SKILL.md and references/*.md of every skill, read and handed to salience.
package skills

import (
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/alanremarc/babavoss/backend/internal/salience"
)

const maxDocBytes = 256 * 1024

func isInside(root, target string) bool {
	if target == root {
		return true
	}
	if root == string(filepath.Separator) {
		return strings.HasPrefix(target, root)
	}
	return strings.HasPrefix(target, root+string(filepath.Separator))
}

func readSafeDoc(realRoot, absFile, relLabel string) (*salience.PromptDoc, bool) {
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
	return &salience.PromptDoc{
		File:  relLabel,
		Lines: salience.CountLines(text),
		Text:  text,
	}, true
}

func readReferencePromptDocs(realRoot string) []salience.PromptDoc {
	docs := []salience.PromptDoc{}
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
			return files.CompareNames(mdEntries[i].Name(), mdEntries[j].Name()) < 0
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

// Promptware reads the promptware of a home, and of the person.
type Promptware struct {
	globalSkillDirs []string
}

// NewPromptware reads globalSkillDirs as the person's own, before the folders an agent keeps in their home folder.
func NewPromptware(globalSkillDirs ...string) *Promptware {
	return &Promptware{globalSkillDirs: globalSkillDirs}
}

type scanRoot struct {
	dir      string
	userHome bool
}

// scan reads the skills of a scope by slug. Of two with one slug, the one in the earlier folder wins.
func (p *Promptware) scan(homeDir string, scope contracts.SkillScope) map[string]salience.AnalyzedSkill {
	absHome := files.Abs(homeDir)

	roots := []scanRoot{}
	if scope == contracts.ScopeAll || scope == contracts.ScopeHome {
		for _, dir := range HomeSkillDirs(absHome) {
			roots = append(roots, scanRoot{dir: dir})
		}
	}

	userHomeDir, _ := os.UserHomeDir()
	if scope == contracts.ScopeAll || scope == contracts.ScopePerson {
		for _, dir := range p.globalSkillDirs {
			roots = append(roots, scanRoot{dir: dir, userHome: true})
		}
		if userHomeDir != "" {
			roots = append(roots,
				scanRoot{dir: filepath.Join(userHomeDir, ".agents", "skills"), userHome: true},
				scanRoot{dir: filepath.Join(userHomeDir, ".claude", "skills"), userHome: true},
			)
		}
	}

	found := make(map[string]salience.AnalyzedSkill)
	seenCanonicalDirs := make(map[string]struct{})

	for _, root := range roots {
		entries, err := os.ReadDir(root.dir)
		if err != nil {
			continue
		}
		sort.Slice(entries, func(i, j int) bool {
			return files.CompareNames(entries[i].Name(), entries[j].Name()) < 0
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
			var docs []salience.PromptDoc
			if hasRootDoc {
				docs = []salience.PromptDoc{*rootDoc}
			} else {
				docs = readReferencePromptDocs(realRoot)
			}
			if len(docs) == 0 {
				continue
			}

			rootText := docs[0].Text
			fm := salience.ParseFrontmatter(rootText)
			rawSlug := fm.Name
			if rawSlug == "" {
				rawSlug = entry.Name()
			}
			slug := salience.ToSlug(rawSlug)
			if slug == "" {
				slug = salience.ToSlug(entry.Name())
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

			title := salience.FirstHeading(rootText)
			if title == "" {
				title = salience.DisplayTitle(slug)
			}
			hasBlueprint := files.IsFile(filepath.Join(candidateDir, contracts.BlueprintManifestName))

			var relPath string
			if root.userHome {
				if userHomeDir != "" {
					relPath = strings.Replace(candidateDir, userHomeDir, "~", 1)
				} else {
					relPath = candidateDir
				}
			} else {
				rel, relErr := filepath.Rel(absHome, candidateDir)
				if relErr != nil || rel == "" {
					relPath = "."
				} else {
					relPath = filepath.ToSlash(rel)
				}
			}

			analyzed := salience.AnalyzePromptSkill(salience.AnalyzeSkillInput{
				Slug:         slug,
				Title:        title,
				Path:         relPath,
				UserHome:     root.userHome,
				HasBlueprint: hasBlueprint,
				Files:        docs,
			})
			found[slug] = analyzed
		}
	}

	return found
}

// List sums up every skill of a scope.
func (p *Promptware) List(homeDir string, scope contracts.SkillScope) salience.SkillsView {
	scanned := p.scan(homeDir, scope)
	skills := make([]salience.SkillSummary, 0, len(scanned))
	for _, a := range scanned {
		skills = append(skills, a.Summary)
	}
	sort.Slice(skills, func(i, j int) bool {
		if skills[i].UserHome != skills[j].UserHome {
			return !skills[i].UserHome
		}
		return files.CompareNames(skills[i].Slug, skills[j].Slug) < 0
	})

	title := "Skills"
	home := "~"
	if scope == contracts.ScopePerson {
		title = "Your skills"
	} else {
		home = core.HomeName(files.Abs(homeDir))
	}

	return salience.SkillsView{
		Title:  title,
		How:    "Zoom into any skill to inspect its Salience GFM framings, cues, leaps, taste axes, and source.",
		Home:   home,
		Skills: skills,
	}
}

// Detail reads one skill, or returns nil when the scope has none of that slug.
func (p *Promptware) Detail(homeDir, slug string, scope contracts.SkillScope) *salience.SkillDetailView {
	scanned := p.scan(homeDir, scope)
	analyzed, ok := scanned[slug]
	if !ok && slug == "babavoss" && scope == contracts.ScopeHome {
		personScanned := p.scan(homeDir, contracts.ScopePerson)
		analyzed, ok = personScanned[slug]
	}
	if !ok {
		return nil
	}
	detail := analyzed.Detail
	return &detail
}
