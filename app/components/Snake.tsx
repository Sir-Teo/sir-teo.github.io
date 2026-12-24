'use client'
import { useEffect, useRef, useState } from 'react'
import { COLS, ROWS, newGame, step, tickMs, type Point } from './snakeRules'

const KEYS: Record<string, Point> = {
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    w: { x: 0, y: -1 },
    s: { x: 0, y: 1 },
    a: { x: -1, y: 0 },
    d: { x: 1, y: 0 },
}
const BEST_KEY = 'teosh:snake-best'

function readBest(): number {
    try {
        return Number(localStorage.getItem(BEST_KEY)) || 0
    } catch {
        return 0
    }
}

export default function Snake({ open, onExit }: { open: boolean; onExit: (score: number, best: number) => void }) {
    const boardRef = useRef<HTMLDivElement>(null)
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const gameRef = useRef(newGame())
    // Quick successive turns are queued, so a fast U-turn is not lost between ticks.
    const turnsRef = useRef<Point[]>([])
    const swipeRef = useRef<Point | null>(null)
    const [started, setStarted] = useState(false)
    const [score, setScore] = useState(0)
    const [best, setBest] = useState(readBest)
    const [over, setOver] = useState(false)

    const draw = () => {
        const canvas = canvasRef.current
        const context = canvas?.getContext('2d')
        if (!canvas || !context) return
        const cell = 20
        canvas.width = COLS * cell
        canvas.height = ROWS * cell
        context.fillStyle = '#1e293b'
        for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) context.fillRect(x * cell + 9, y * cell + 9, 2, 2)
        // The walls end the game, so show where they are.
        context.strokeStyle = '#475569'
        context.lineWidth = 2
        context.strokeRect(1, 1, canvas.width - 2, canvas.height - 2)
        const { food, body } = gameRef.current
        context.fillStyle = '#fbbf24'
        context.beginPath()
        context.arc((food.x + 0.5) * cell, (food.y + 0.5) * cell, 6, 0, Math.PI * 2)
        context.fill()
        body.forEach((p, i) => {
            context.fillStyle = i ? '#34d399' : '#a7f3d0'
            context.fillRect(p.x * cell + 1, p.y * cell + 1, cell - 2, cell - 2)
        })
    }

    useEffect(draw, [])
    useEffect(() => {
        if (open) boardRef.current?.focus({ preventScroll: true })
    }, [open])

    useEffect(() => {
        if (!open || !started || over) return
        let timer = 0
        const tick = () => {
            // Hold still while the tab is in the background.
            if (!document.hidden) {
                const game = (gameRef.current = step(gameRef.current, turnsRef.current.shift()))
                draw()
                setScore(game.score)
                if (game.over) {
                    setOver(true)
                    setBest(previous => {
                        const next = Math.max(previous, game.score)
                        try {
                            localStorage.setItem(BEST_KEY, String(next))
                        } catch {}
                        return next
                    })
                    return
                }
            }
            timer = window.setTimeout(tick, tickMs(gameRef.current.score))
        }
        timer = window.setTimeout(tick, 120)
        return () => window.clearTimeout(timer)
    }, [open, started, over])

    const restart = () => {
        gameRef.current = newGame()
        turnsRef.current = []
        setScore(0)
        setOver(false)
        setStarted(true)
        draw()
    }
    const turn = (direction: Point) => {
        if (over) return
        if (turnsRef.current.length < 2) turnsRef.current.push(direction)
        setStarted(true)
    }

    return (
        <div
            ref={boardRef}
            tabIndex={open ? 0 : -1}
            role="application"
            aria-label="Snake. Arrow keys to steer, Escape to quit."
            className="terminal-screen snake"
            onKeyDown={event => {
                const direction = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key]
                if (event.ctrlKey || event.metaKey || event.altKey) return
                if (direction) turn(direction)
                else if (event.key === 'Escape' || event.key === 'q') onExit(score, best)
                else if ((event.key === 'Enter' || event.key === ' ') && (over || !started)) restart()
                else return
                event.preventDefault()
            }}
            onPointerDown={event => {
                swipeRef.current = { x: event.clientX, y: event.clientY }
                if (over || !started) restart()
            }}
            onPointerMove={event => {
                const from = swipeRef.current
                if (!from) return
                const x = event.clientX - from.x
                const y = event.clientY - from.y
                if (Math.max(Math.abs(x), Math.abs(y)) < 22) return
                turn(Math.abs(x) > Math.abs(y) ? { x: Math.sign(x), y: 0 } : { x: 0, y: Math.sign(y) })
                // Carry on from here, so one long drag can make several turns.
                swipeRef.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerUp={() => {
                swipeRef.current = null
            }}
            onPointerCancel={() => {
                swipeRef.current = null
            }}
        >
            <p className="snake-score">
                <span>score {score}</span>
                <span>best {Math.max(best, score)}</span>
            </p>
            <div className="snake-board">
                <canvas ref={canvasRef} />
                {(over || !started) && (
                    <p role="status">
                        <strong>{over ? 'Game over' : 'Snake'}</strong>
                        <span className="snake-keys">
                            {over ? 'Enter to play again · Esc to quit' : 'Arrow keys or WASD · Esc to quit'}
                        </span>
                        <span className="snake-touch">
                            {over ? 'Tap to play again' : 'Tap to start, swipe to turn'}
                        </span>
                    </p>
                )}
            </div>
        </div>
    )
}
