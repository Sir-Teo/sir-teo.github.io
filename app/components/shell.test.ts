import { describe, expect, it } from 'vitest'
import { splitSteps, suggest, wrapWords } from './shell'
import { COLS, newGame, step } from './snakeRules'

describe('splitSteps', () => {
    it('splits on &&, || and ; but not on a pipe', () => {
        expect(splitSteps('a | b && c; d || e')).toEqual([
            { command: 'a | b', after: '' },
            { command: 'c', after: '&&' },
            { command: 'd', after: ';' },
            { command: 'e', after: '||' },
        ])
    })
    it('leaves quoted text alone', () => {
        expect(splitSteps('echo "a && b; c"')).toEqual([{ command: 'echo "a && b; c"', after: '' }])
    })
    it('allows a trailing ; and exposes a dangling &&', () => {
        expect(splitSteps('ls;')).toHaveLength(1)
        expect(splitSteps('ls &&')[1].command).toBe('')
    })
})

describe('suggest', () => {
    it('prefers the latest history over command names', () => {
        expect(suggest('op', ['open github', 'open katrain'], ['open'])).toBe('en katrain')
        expect(suggest('neo', [], ['neofetch'])).toBe('fetch')
        expect(suggest('', ['ls'], ['ls'])).toBe('')
    })
})

it('wraps words, splitting ones that are too long', () => {
    expect(wrapWords('one two three', 7)).toEqual(['one two', 'three'])
    expect(wrapWords('abcdefgh', 3)).toEqual(['abc', 'def', 'gh'])
})

describe('snake', () => {
    const start = () => ({ ...newGame(() => 0), food: { x: 7, y: 7 } })
    it('grows and scores when it eats', () => {
        const next = step(start(), undefined, () => 0)
        expect(next.score).toBe(1)
        expect(next.body).toHaveLength(4)
    })
    it('ignores a reversal', () => {
        expect(step(start(), { x: -1, y: 0 }, () => 0).body[0]).toEqual({ x: 7, y: 7 })
    })
    it('ends at the wall', () => {
        let game = { ...start(), food: { x: 0, y: 0 } }
        for (let i = 0; i < COLS; i++) game = step(game, undefined)
        expect(game.over).toBe(true)
        expect(game.body[0].x).toBe(COLS - 1)
    })
})
