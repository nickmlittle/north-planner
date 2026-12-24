import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { HandMove } from '../domain/movedByHand'
import type { ListedMove, ListNotice, Transfer } from '../domain/northMoves'
import { LEAVE, type MoveListControls, type PressOutcome } from '../state/useMoveList'
import { useSettled } from './onePress'
import { pounds } from './spendingFormat'

/** What a list of moves North makes says, and how it takes presses, for `MoveListParts`. */

/** What a move's places and its bank are called. `account` is the account whose main balance the money passes through. */
export type MoveNames = { from: string; to: string; account: string; bank: string }
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Over the moves while North asks. There's no way to say part of one is done. */
export const TICK_DONE = 'Tick any that are already done. If only part of one is, move the rest yourself first.'
/** "Out of Groceries, into the Amex pot". North's own, left part-way, says whose it was. */
export const handText = ({ from, to, byNorth }: HandMove, nameOf: (potId: string) => string) => [from && `Out of ${nameOf(from)}`, to && `${from ? 'into' : 'Into'} ${nameOf(to)}`, byNorth && 'by North'].filter(Boolean).join(', ')

/** Why a move is the person's, or what stopped it. */
export function whyText(move: ListedMove, { from, to, account, bank }: MoveNames, { viewer, perMovePence, nameOf, textOf }: { viewer: string; perMovePence: number; nameOf: (adultId: string) => string; /** "£30.00 from Groceries". */ textOf: (transfer: Transfer) => string }): string | undefined {
  const amount = pounds(move.pence), mine = move.transfer?.adultId === viewer
  switch (move.is) {
    case 'held': return move.waitsFor && `Waits for the ${textOf(move.waitsFor)}.`
    case 'half-made': return move.noFinish ? `It left ${from}, and North can’t finish it now. If it isn’t in ${to}, move it there from ${account}’s main balance. Once it’s there, press ${LEAVE}.`
      : `It left ${from} but isn’t in ${to} yet. ${move.transfer!.reason === 'too-little-money' ? `The ${amount} went to ${account}’s main balance, which now holds too little to finish.` : `The ${amount} is in ${account}’s main balance.`}${mine ? '' : ` ${nameOf(move.transfer!.adultId)} can finish it.`}`
    case 'unsure': return `${bank} hasn’t said if this went${move.transfer!.canLeave ? `, and doesn’t show it. To move it yourself, press ${LEAVE} first.` : '. North is checking, so don’t move it yourself yet.'}`
    case 'failed': return move.transfer!.reason === 'no-answer' ? `${bank} didn’t answer, and its record shows nothing moved.` : move.transfer!.reason === 'bank-refused' ? `${bank} said no, so nothing moved.${move.transfer!.canLeave ? ` If ${from} is locked, press ${LEAVE} and move it in ${bank}.` : ''}` : move.transfer!.reason === 'too-little-money' ? `${bank} said there wasn’t enough money, so nothing moved.` : move.transfer!.canLeave ? `North can’t tell if this went. Before you move it in ${bank}, press ${LEAVE}.` : `North can’t tell yet if this went, so don’t move it yourself.`
    case 'short': return move.short ? `${capital(from)} holds ${pounds(move.short.heldPence)}, ${pounds(move.short.shortPence)} short, so nothing moved.` : `${bank} said there wasn’t enough money, so nothing moved.`
    case 'yours': return move.why === 'over-move-limit' ? `Over your ${pounds(perMovePence)} limit for one move.` : move.why === 'left' ? mine ? 'You left this one for yourself.' : `This one was left to move in ${bank}.`
      : move.why === 'not-linked' ? 'This isn’t linked, so North can’t move it.' : 'It’s in another account, so North can’t move it.'
    default: return undefined
  }
}
export const LOOKS = { todo: 'todo', held: 'held', moving: 'moving', unsure: 'moving', 'half-made': 'stuck', short: 'stuck', failed: 'stuck' } as const
export type NorthIs = keyof typeof LOOKS
/** Whether a move is one of North's to show, not the person's. */
export const isNorths = (move: ListedMove | undefined): move is ListedMove & { is: NorthIs } => !!move && move.is in LOOKS

/** Unticked means not done, so the button says so. */
const answerText = (left: number, ticked: number) => ticked ? left === 1 ? 'The other one isn’t done' : `The other ${left} aren’t done` : left === 1 ? 'It isn’t done' : 'None are done'
const count = (moves: number, rest: boolean) => rest ? `the other ${moves}` : moves === 2 ? 'both' : `all ${moves}`
/** `total` is off when the amounts go both ways, because their sum is then not what the page says it's about. */
export function buttonText({ button }: Pick<MoveListControls, 'button'>, total: boolean, nameOf: (adultId: string) => string): string {
  switch (button!.kind) {
    case 'moving': return button!.by ? `${nameOf(button!.by)} is moving ${button!.count > 1 ? 'these' : 'this'}` : button!.count > 1 ? `Moving ${button!.place} of ${button!.count}…` : 'Moving…'
    case 'finish': return `Finish moving ${pounds(button!.move.pence)}`
    case 'again': return `Try ${pounds(button!.move.pence)} again`
    case 'answer': return answerText(button!.left, button!.ticked)
    case 'all': return button!.moves.length === 1 ? `Move ${pounds(button!.pence)}` : `Move ${count(button!.moves.length, button!.rest)}${total ? ` · ${pounds(button!.pence)}` : ''}`
  }
}

export function noticeText(notice: ListNotice, bank: string, { left, done, couple, canTurnOn, nameOf }: { left: number; done: boolean; couple: boolean; canTurnOn: boolean; nameOf: (adultId: string) => string }): string {
  const these = left === 1 ? 'this' : 'these', next = !left ? 'finish this' : `move ${done ? 'the rest' : these}`
  switch (notice.kind) {
    case 'approve-again': return `${bank} needs approving again before North can ${next}.${notice.by ? ` ${nameOf(notice.by)} can do that.` : ''}`
    case 'off': {
      const off = notice.everyone ? `Moving money has been turned off${couple ? ' for both of you' : ''}.` : 'Moving money has been turned off for you.'
      if (!canTurnOn) return left ? `${off} Copy ${these}.` : off
      return notice.halfPence ? `${off} Turn it on again and North can finish the ${pounds(notice.halfPence)}.` : left ? `${off} Copy ${these}, or turn it on again.` : off
    }
    case 'over-day': return !notice.leftPence ? `You can’t move any more today. Copy ${these}, or come back tomorrow.` : notice.fits ? `You can move ${pounds(notice.leftPence)} more today, and these come to ${pounds(notice.pence)}. Move some of them now.`
      : `You can move ${pounds(notice.leftPence)} more today, which isn’t enough for ${left === 1 ? 'this one. Copy it' : 'any of these. Copy them'}, or come back tomorrow.`
  }
}
export function outcomeText(outcome: PressOutcome, bank: string, { viewer, left, nameOf }: { viewer: string; left: number; nameOf: (adultId: string) => string }): string {
  const rest = left ? ' Here’s what’s left.' : ''
  switch (outcome.kind) {
    case 'changed': return outcome.some ? `This list has changed, so the rest didn’t move.${rest}` : outcome.by === viewer ? `You moved one on another device, so this press moved nothing.${rest}` : `${outcome.by ? `${nameOf(outcome.by)} moved one while this was open` : 'This list has changed'}, so your press moved nothing.${rest}`
    case 'asks': return 'Someone moved money by hand while this was open, so your press moved nothing. Look at what’s new first.'
    case 'unsaved': return 'Your last change hasn’t saved yet, so this press moved nothing. Try again.'
    case 'already-moving': return outcome.wait ? 'North is still checking an earlier move, so your press moved nothing. Press again in a few minutes.' : `One of these is already on its way, so your press moved nothing.${rest}`
    case 'one-is-yours': return `${outcome.only ? 'This one' : 'One of these'} is yours to move, so nothing moved. It’s listed below.`
    case 'over-day': return 'That’s more than you can move today, so nothing moved.'
    case 'off': return 'Moving money has been turned off, so nothing moved.'
    case 'unavailable': return `North can’t move money for you right now, so this press moved nothing. ${left ? `Copy ${left === 1 ? 'this' : 'these'}, or come back later.` : 'Try again later.'}`
    case 'not-yet': return outcome.leaving ? `North is still checking the ${pounds(outcome.pence)} with ${bank}. Press ${outcome.leaving} again in a few minutes.` : `North is still checking the ${pounds(outcome.pence)} with ${bank}. Press again in a minute.`
    case 'no-answer': return 'North couldn’t be reached, so money may or may not have moved. Press again: nothing moves twice.'
    case 'not-reached': return `${bank} couldn’t be reached, so ${outcome.some ? 'the rest didn’t move' : 'this press moved nothing'}. Try again.`
    case 'not-heard': return `North may not have heard that. Press ${outcome.press} again.`
  }
}

/** What a screen reader hears as the moves go through: the one being made, then how many went. */
export const spokenText = (list: MoveListControls, textOf: (move: ListedMove) => string): string => {
  const moving = list.button?.kind === 'moving' ? [...list.moves, ...list.extra].filter(move => move.is === 'moving').at(-1) : undefined
  return moving ? `Moving ${textOf(moving)}` : list.finished ? `${list.finished.done} of ${list.finished.count} moved` : ''
}

/**
 * For half a second after the list changes, whoever changed it, a press can only be meant for what was there before.
 */
export const useListSettled = (list: MoveListControls, byHand: readonly HandMove[]) => useSettled([list.button?.kind ?? '', ...byHand.map(move => move.key), ...[...list.moves, ...list.extra].map(move => `${move.key} ${move.is} ${move.pence}`)].join('|'))

/** Focus on a move's box, which is drawn again as it's ticked, or its row moves to another part. False if it has none to press. */
export function focusTick(row: string): boolean {
  const box = [...window.document.querySelectorAll<HTMLInputElement>('[data-tick]')].find(each => each.dataset.tick === row && !each.disabled)
  box?.focus({ preventScroll: true })
  return !!box
}

/** A press takes its own button away. Focus then goes to the list's button, or whatever has taken its place, or else the list itself (`tabIndex={-1}`), not to the top of the page. From a box it stays on that move's, and never goes to the button, which another Space would press. */
export function useListFocus(list: RefObject<HTMLElement | null>) {
  const focused = useRef<Element | null>(null)
  useEffect(() => {
    const seen = () => { focused.current = list.current?.contains(window.document.activeElement) ? window.document.activeElement : null }
    window.document.addEventListener('focusin', seen)
    return () => window.document.removeEventListener('focusin', seen)
  }, [list])
  useLayoutEffect(() => {
    const was = focused.current
    if (!was || was.isConnected && !(was as HTMLButtonElement).disabled || window.document.activeElement !== window.document.body && window.document.activeElement !== was) return
    focused.current = null
    const { tick } = (was as HTMLElement).dataset
    if (tick && focusTick(tick)) return
    ;(!tick && list.current?.querySelector<HTMLElement>('.move-press button, .moves-all button') || list.current)?.focus({ preventScroll: true })
  })
}
