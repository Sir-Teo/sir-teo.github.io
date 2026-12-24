// Rules of the terminal's `snake`, kept apart from drawing so they can be tested.
export type Point = { x: number; y: number }
export type Game = { body: Point[]; dir: Point; food: Point; score: number; over: boolean }
export const COLS = 26
export const ROWS = 14

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y

export function placeFood(body: Point[], random: () => number): Point {
    const free: Point[] = []
    for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLS; x++) if (!body.some(p => same(p, { x, y }))) free.push({ x, y })
    return free[Math.floor(random() * free.length)] ?? { x: -1, y: -1 }
}

export function newGame(random = Math.random): Game {
    const body = [6, 5, 4].map(x => ({ x, y: 7 }))
    return { body, dir: { x: 1, y: 0 }, food: placeFood(body, random), score: 0, over: false }
}

export function step(game: Game, turn: Point | undefined, random = Math.random): Game {
    if (game.over) return game
    // Reversing into yourself is ignored rather than fatal.
    const dir = turn && (turn.x !== -game.dir.x || turn.y !== -game.dir.y) ? turn : game.dir
    const head = { x: game.body[0].x + dir.x, y: game.body[0].y + dir.y }
    const ate = same(head, game.food)
    // The tail moves out of the way this turn unless the snake grows.
    const rest = ate ? game.body : game.body.slice(0, -1)
    if (head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS || rest.some(p => same(p, head)))
        return { ...game, dir, over: true }
    const body = [head, ...rest]
    return {
        body,
        dir,
        food: ate ? placeFood(body, random) : game.food,
        score: game.score + (ate ? 1 : 0),
        over: ate && body.length === COLS * ROWS,
    }
}

export const tickMs = (score: number) => Math.max(65, 140 - score * 3)
