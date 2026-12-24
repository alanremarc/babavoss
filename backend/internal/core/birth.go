// The name and the avatars a baba and a blueprint get when their author gives no rule, and what any rule's answer must be.
package core

import (
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"slices"
	"strings"
	"unicode/utf8"
)

const (
	maxNameRunes   = 80
	maxAvatarBytes = 16 * 1024
	svgNamespace   = "http://www.w3.org/2000/svg"
)

// CleanName folds white space and checks the length.
func CleanName(raw string) (string, error) {
	name := strings.Join(strings.Fields(raw), " ")
	if utf8.RuneCountInString(name) > maxNameRunes {
		return "", fmt.Errorf("a name can be at most %d characters long", maxNameRunes)
	}
	return name, nil
}

// NameTaken compares names as people do, without regard to case, and as an address writes them, so that no two babas
// share a link.
func NameTaken(name string, taken []string) bool {
	word := AddressWord(name)
	return slices.ContainsFunc(taken, func(other string) bool {
		return strings.EqualFold(other, name) || (word != "" && word == AddressWord(other))
	})
}

// CleanAvatar checks that an avatar is one square SVG image.
func CleanAvatar(raw string) (string, error) {
	svg := strings.TrimSpace(raw)
	if len(svg) > maxAvatarBytes {
		return "", fmt.Errorf("an avatar can be at most %d KB", maxAvatarBytes/1024)
	}
	decoder := xml.NewDecoder(strings.NewReader(svg))
	var root *xml.StartElement
	for {
		token, err := decoder.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", fmt.Errorf("an avatar must be an SVG: %w", err)
		}
		if start, ok := token.(xml.StartElement); ok && root == nil {
			root = &start
		}
	}
	if root == nil || root.Name.Local != "svg" {
		return "", errors.New("an avatar must be an SVG")
	}
	if root.Name.Space != svgNamespace {
		return "", fmt.Errorf(`the <svg> of an avatar needs xmlns="%s"`, svgNamespace)
	}
	for _, attr := range root.Attr {
		if attr.Name.Local != "viewBox" {
			continue
		}
		var x, y, w, h float64
		if _, err := fmt.Sscan(strings.ReplaceAll(attr.Value, ",", " "), &x, &y, &w, &h); err == nil && w > 0 && w == h {
			return svg, nil
		}
	}
	return "", errors.New(`an avatar needs a square viewBox, such as "0 0 100 100"`)
}

// draws gives numbers in [0, 1) that follow from the seed alone (FNV-1a into Mulberry32). The SDK's drawsFrom gives the same.
func draws(seed string) func() float64 {
	state := uint32(2166136261)
	for i := range len(seed) {
		state = (state ^ uint32(seed[i])) * 16777619
	}
	return func() float64 {
		state += 0x6d2b79f5
		t := (state ^ state>>15) * (1 | state)
		t = (t + (t^t>>7)*(61|t)) ^ t
		return float64(t^t>>14) / (1 << 32)
	}
}

func pick[T any](draw func() float64, from []T) T {
	return from[int(draw()*float64(len(from)))]
}

var (
	nameStarts = strings.Fields("ba be bi bo da de di do fa fe fi fo ga ha ja jo ka ke ki ko la le li lo lu ma me mi mo na ne ni no nu o pa pe ra re ri ro ru sa se si so su ta te ti to tu va ve vi wa we wi yo yu za ze zo")
	nameEnds   = strings.Fields("bi bo da do fi ka ki ko la li lo lu ma mi mo na ni no nu ra ri ro ru sa si so ta ti to va vi vo za zi zo")
	// Two syllables that already mean something nobody wants to be called, in English, Romance and Slavic languages.
	unwanted = strings.Fields("dado didi fefa kaka kaki kako loka mama memo nazi papa pedo peda pena peni popo puta rapa sado sida tata teta titi toto baka bobo dodo homo viki lolo hamas loli negro nero suka suki sosi sosa siki sika beda yobi yobo zona fiki debi gadi zada zado zadi nuda nudo wili nasi")
)

// DefaultName is a short, soft name that no other baba of the voss has.
func DefaultName(seed string, taken []string) string {
	draw := draws("name " + seed)
	name := ""
	for range 64 {
		syllables := pick(draw, nameStarts) + pick(draw, nameEnds)
		if slices.Contains(unwanted, syllables) || syllables[:len(syllables)/2] == syllables[len(syllables)/2:] {
			continue
		}
		name = strings.ToUpper(syllables[:1]) + syllables[1:]
		if !NameTaken(name, taken) {
			return name
		}
	}
	if name == "" {
		name = "Baba"
	}
	for n := 2; ; n++ {
		if numbered := fmt.Sprintf("%s %d", name, n); !NameTaken(numbered, taken) {
			return numbered
		}
	}
}

func square(content string) string {
	return `<svg xmlns="` + svgNamespace + `" viewBox="0 0 100 100">` + content + `</svg>`
}

// DefaultAvatar is a baba's own half: a rosette of circles in half-steps of one hue, mirrored around the centre.
func DefaultAvatar(seed string) string {
	draw := draws(seed)
	hue := int(draw()*18) * 20
	light := int(draw()*8) * 45
	fold := pick(draw, []int{2, 3, 4, 5, 6})
	turn := pick(draw, []float64{0, 0.5})

	var out strings.Builder
	fmt.Fprintf(&out, `<defs><linearGradient id="g" gradientTransform="rotate(%d .5 .5)" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="oklch(.58 .15 %d)"/><stop offset="1" stop-color="oklch(.34 .1 %d)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/>`, light, hue, hue+18)
	circle := func(x, y, r float64, tone string, opacity string) {
		fmt.Fprintf(&out, `<circle cx="%.1f" cy="%.1f" r="%.1f" fill="oklch(%s %d)" fill-opacity="%s"/>`, x, y, r, tone, hue, opacity)
	}

	// A wide disc behind the ring adds one more half-step.
	if draw() < 0.4 {
		circle(50, 50, 34, ".72 .14", ".42")
	}
	// The ring's circles stand apart, touch, or overlap; where they overlap, their tones add up.
	distance := 23.0
	switch fold {
	case 2:
		distance = 17
	case 3:
		distance = 20
	}
	r := math.Min(44-distance, distance*math.Sin(math.Pi/float64(fold))*pick(draw, []float64{0.8, 1.12, 1.45}))
	for i := range fold {
		// The first circle stands straight up, so every ring mirrors left to right.
		angle := (float64(i)+turn)/float64(fold)*2*math.Pi - math.Pi/2
		circle(50+math.Cos(angle)*distance, 50+math.Sin(angle)*distance, r, ".88 .11", ".66")
	}
	if draw() < 0.5 {
		core := 11.0
		if fold <= 3 {
			core = 9
		}
		circle(50, 50, core, ".97 .03", "1")
	}
	return square(out.String())
}

const ink = `oklch(.97 .012 90)`

var marks = []string{
	`<path d="M22 30h56M22 50h56M22 70h34" stroke="INK" stroke-width="10" stroke-linecap="round" fill="none"/>`,
	`<path d="M27 74V46a23 23 0 0 1 46 0v28" stroke="INK" stroke-width="11" stroke-linecap="round" fill="none"/>`,
	`<path d="M50 20 80 50 50 80 20 50z" fill="INK"/>`,
	`<path d="M24 26h23v23H24zM53 51h23v23H53z" fill="INK"/>`,
	`<path d="M32 26 72 50 32 74z" fill="INK" stroke="INK" stroke-width="6" stroke-linejoin="round"/>`,
	`<path d="M20 63a30 30 0 0 1 60 0z" fill="INK"/>`,
	`<path d="M26 39 50 61 74 39" stroke="INK" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
	`<circle cx="50" cy="50" r="24" stroke="INK" stroke-width="11" fill="none"/>`,
	`<path d="M50 24v52M24 50h52" stroke="INK" stroke-width="12" stroke-linecap="round"/>`,
	`<path d="M32 26v48M50 40v34M68 32v42" stroke="INK" stroke-width="11" stroke-linecap="round"/>`,
}

// DefaultMark is a blueprint's half when its author drew none: one flat, bold mark.
func DefaultMark(skill string) string {
	draw := draws("blueprint " + skill)
	hue := int(draw()*12) * 30
	mark := strings.ReplaceAll(pick(draw, marks), "INK", ink)
	return square(fmt.Sprintf(`<rect width="100" height="100" fill="oklch(.42 .09 %d)"/>%s`, hue, mark))
}
