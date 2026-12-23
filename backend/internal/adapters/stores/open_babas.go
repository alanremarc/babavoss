// The list of babas that were open, so that a restarted voss opens them again.
package stores

import "github.com/alanremarc/babavoss/backend/internal/contracts"

type openBabasFile struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Babas         []contracts.OpenBabaRecord `json:"babas"`
}

// WriteOpenBabas saves the list of open babas.
func WriteOpenBabas(paths DataPaths, babas []contracts.OpenBabaRecord) error {
	if babas == nil {
		babas = []contracts.OpenBabaRecord{}
	}
	return writeJSON(paths.OpenBabasFile, openBabasFile{SchemaVersion: 1, Babas: babas})
}

// ReadOpenBabas reads the list of babas that were open, or nil when there is none.
func ReadOpenBabas(paths DataPaths) ([]contracts.OpenBabaRecord, error) {
	var held openBabasFile
	if found, err := readNamedJSON(paths.OpenBabasFile, &held); err != nil || !found {
		return nil, err
	}
	out := make([]contracts.OpenBabaRecord, 0, len(held.Babas))
	seen := make(map[string]bool)
	for _, rec := range held.Babas {
		if rec.BabaID == "" || rec.Skill == "" || seen[rec.BabaID] {
			continue
		}
		seen[rec.BabaID] = true
		out = append(out, rec)
	}
	return out, nil
}
