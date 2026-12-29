// One-time conversion of personal library records to project and baba paths.
package local

import (
	"encoding/json"
	"errors"
	"net/url"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func (s *Store) MigrateLinks(apps *Apps) error {
	tx, err := s.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.Query(`SELECT kind,name,value FROM personal
		WHERE name GLOB '/b/*/*' AND kind IN ('bookmark','visit','observation','seen','stale')`)
	if err != nil {
		return err
	}
	type record struct{ kind, key, value string }
	var records []record
	for rows.Next() {
		var row record
		if err := rows.Scan(&row.kind, &row.key, &row.value); err != nil {
			rows.Close()
			return err
		}
		records = append(records, row)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	convert := func(raw string) string {
		path, query, _ := strings.Cut(raw, "?")
		if path == "/b/voss/home" {
			q, err := url.ParseQuery(query)
			if err != nil {
				return raw
			}
			if q.Get("view") == "settings" {
				q.Del("view")
				if len(q) > 0 {
					return "/settings?" + q.Encode()
				}
				return "/settings"
			}
			if q.Get("scope") == "personal" {
				return "/personal"
			}
			return "/" + q.Get("project")
		}
		parts := strings.Split(path, "/")
		if len(parts) != 5 || parts[1] != "b" {
			return raw
		}
		scope := parts[2]
		if scope == "project" {
			scope = projectName(apps.Root)
		}
		target := "/" + scope + "/" + parts[4]
		if owner := apps.Resolve(target); owner != "" && owner != strings.TrimPrefix(path, "/b/") {
			return raw
		}
		return target + raw[len(path):]
	}
	for _, row := range records {
		target := convert(row.key)
		if target == row.key {
			continue
		}
		switch row.kind {
		case "bookmark", "visit":
			var entry domain.Entry
			if err := json.Unmarshal([]byte(row.value), &entry); err != nil {
				return err
			}
			entry.URL = target
			data, _ := json.Marshal(entry)
			row.value = string(data)
		case "observation", "seen":
			var obs domain.Observation
			if err := json.Unmarshal([]byte(row.value), &obs); err != nil {
				return err
			}
			for i, signal := range obs.Attention {
				obs.Attention[i].URL = convert(signal.URL)
			}
			data, _ := json.Marshal(obs)
			row.value = string(data)
		}
		if _, err := tx.Exec("UPDATE personal SET name=?, value=? WHERE kind=? AND name=?", target, row.value, row.kind, row.key); err != nil {
			return errors.New("could not migrate saved view links without losing data")
		}
	}
	return tx.Commit()
}
