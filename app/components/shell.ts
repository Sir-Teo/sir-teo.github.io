// Text-level pieces of the terminal: splitting a line into commands, pipes and
// words. No React and no state, so they can be tested directly.

export type Step = { command: string; after: '' | '&&' | '||' | ';' }

// `a && b; c` → steps, each knowing what joined it to the one before. Quote-aware.
export function splitSteps(line: string): Step[] {
    const steps: Step[] = []
    let after: Step['after'] = ''
    let current = ''
    let quote = ''
    for (let i = 0; i < line.length; i++) {
        const c = line[i]
        const pair = line.slice(i, i + 2)
        if (quote) {
            if (c === quote) quote = ''
        } else if (c === '"' || c === "'") quote = c
        else if (c === ';' || pair === '&&' || pair === '||') {
            steps.push({ command: current.trim(), after })
            after = c === ';' ? ';' : (pair as '&&' | '||')
            current = ''
            if (c !== ';') i++
            continue
        }
        current += c
    }
    // A trailing `;` is allowed; a trailing `&&` leaves an empty command to report.
    if (current.trim() || after !== ';') steps.push({ command: current.trim(), after })
    return steps
}

// The rest of the most recent matching line, shown greyed out ahead of the cursor.
export function suggest(input: string, history: string[], names: string[]): string {
    if (!input.trim()) return ''
    const recent = [...history].reverse().find(h => h.length > input.length && h.startsWith(input))
    const match = recent ?? names.find(n => n.length > input.length && n.startsWith(input))
    return match ? match.slice(input.length) : ''
}

export function wrapWords(text: string, width: number): string[] {
    const lines: string[] = []
    let line = ''
    for (let word of text.split(/\s+/).filter(Boolean)) {
        while (word.length > width) {
            if (line) lines.push(line)
            line = ''
            lines.push(word.slice(0, width))
            word = word.slice(width)
        }
        if (line && line.length + 1 + word.length > width) {
            lines.push(line)
            line = word
        } else line = line ? `${line} ${word}` : word
    }
    if (line) lines.push(line)
    return lines
}
