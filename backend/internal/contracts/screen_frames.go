// WebSocket frames between the voss and a screen of a baba.
package contracts

import "encoding/json"

// ScreenToVoss is a frame from a screen: "act", "view", "skill_settings_get", or "skill_settings_patch".
type ScreenToVoss struct {
	Type    string         `json:"type"`
	ID      string         `json:"id,omitempty"`
	Action  string         `json:"action,omitempty"`
	Payload any            `json:"payload,omitempty"`
	Route   string         `json:"route,omitempty"`
	Layer   ConfigLayer    `json:"layer,omitempty"`
	Values  map[string]any `json:"values,omitempty"`
	Reset   bool           `json:"reset,omitempty"`
	Keys    []string       `json:"keys,omitempty"`
}

// VossToScreen is a frame to a screen: "screen", "act_result", "view_result", "view_push", "reload", "appearance_push",
// "skill_settings_push", "skill_settings_result", or "error".
type VossToScreen struct {
	Type          string                        `json:"type"`
	ID            string                        `json:"id,omitempty"`
	Gen           int                           `json:"gen,omitempty"`
	OK            bool                          `json:"ok,omitempty"`
	Result        *ActResult                    `json:"result,omitempty"`
	View          *BabaView                     `json:"view,omitempty"`
	Settings      *StudioSettings               `json:"settings,omitempty"`
	SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings,omitempty"`
	Error         *HostErrorShape               `json:"error,omitempty"`
}

// MarshalJSON emits exactly the fields of each frame type.
func (m VossToScreen) MarshalJSON() ([]byte, error) {
	switch m.Type {
	case "screen":
		return json.Marshal(struct {
			Type string `json:"type"`
			Gen  int    `json:"gen"`
		}{Type: m.Type, Gen: m.Gen})
	case "act_result":
		return json.Marshal(struct {
			Type   string     `json:"type"`
			ID     string     `json:"id"`
			Gen    int        `json:"gen"`
			Result *ActResult `json:"result"`
			View   *BabaView  `json:"view,omitempty"`
		}{Type: m.Type, ID: m.ID, Gen: m.Gen, Result: m.Result, View: m.View})
	case "view_result":
		return json.Marshal(struct {
			Type string    `json:"type"`
			ID   string    `json:"id"`
			Gen  int       `json:"gen"`
			View *BabaView `json:"view"`
		}{Type: m.Type, ID: m.ID, Gen: m.Gen, View: m.View})
	case "view_push":
		return json.Marshal(struct {
			Type string    `json:"type"`
			Gen  int       `json:"gen"`
			View *BabaView `json:"view"`
		}{Type: m.Type, Gen: m.Gen, View: m.View})
	case "reload":
		return json.Marshal(struct {
			Type string `json:"type"`
		}{Type: m.Type})
	case "appearance_push":
		return json.Marshal(struct {
			Type     string          `json:"type"`
			Settings *StudioSettings `json:"settings"`
		}{Type: m.Type, Settings: m.Settings})
	case "skill_settings_push":
		return json.Marshal(struct {
			Type          string                        `json:"type"`
			SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings"`
		}{Type: m.Type, SkillSettings: m.SkillSettings})
	case "skill_settings_result":
		if m.OK {
			return json.Marshal(struct {
				Type          string                        `json:"type"`
				ID            string                        `json:"id"`
				OK            bool                          `json:"ok"`
				SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings"`
			}{Type: m.Type, ID: m.ID, OK: true, SkillSettings: m.SkillSettings})
		}

		return json.Marshal(struct {
			Type  string          `json:"type"`
			ID    string          `json:"id"`
			OK    bool            `json:"ok"`
			Error *HostErrorShape `json:"error"`
		}{Type: m.Type, ID: m.ID, Error: m.Error})
	case "error":
		return json.Marshal(struct {
			Type  string          `json:"type"`
			ID    string          `json:"id,omitempty"`
			Error *HostErrorShape `json:"error"`
		}{Type: m.Type, ID: m.ID, Error: m.Error})
	default:
		type alias VossToScreen
		return json.Marshal(alias(m))
	}
}
