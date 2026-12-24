import { useEffect, useId, useState } from 'react'
import { Check, CircleAlert } from 'lucide-react'
import { contentIcon, FieldError, Seal, Sheet } from '../../components/ui'
import type { BudgetDocument } from '../../domain/budgetDocument'
import { shortAccountLabels } from '../../domain/accountNames'
import { answerMatch, chooseMatch, type Match as MatchedPot } from '../../domain/setup/matching'
import type { Preview } from '../../domain/setup/preview'
import { afterMatching, answerConflict, answerOneAtATime, finishIntro, matchIntro, moneyToMoveIn, otherChanges, unchanged } from '../../domain/setup/steps'
import { agreeWords, balancesIntro, doneWords, lostWords, mainNote, matchedRows, newWords, nextMoves, NOTHING_MATCHED, stopsAsking, UNDO_NOTE } from '../../domain/setup/words'
import type { HouseholdBudgetScope } from '../../state/householdBudgetApi'
import type { SetupWork } from '../../state/useSetup'
import { useUndoSetup } from '../../state/useUndoSetup'
import { Actions, Answers, Ask, Changes, Head, Questions, Same } from './SetupParts'
import { goToAsk } from './goToAsk'
import { UndoSetup } from './UndoSetup'

type Step = { work: SetupWork; change: SetupWork['change']; bank: string; today: string }
const namesOf = (document: BudgetDocument) => shortAccountLabels(document.budget.accounts, document.household.adults)

/** Goes to a question once the step it's on is showing, after the page has gone to its heading. */
function useAim(aim: string | undefined) {
  useEffect(() => {
    if (!aim) return
    const timer = window.setTimeout(() => goToAsk([aim]))
    return () => window.clearTimeout(timer)
  }, [aim])
}

// ——— 3 · Which pot is which ———
export function Match({ work: { preview, draft, go }, change, bank, document, onBack }: Step & { document: BudgetDocument; onBack: () => void }) {
  const [tried, setTried] = useState(false), [changing, setChanging] = useState<MatchedPot>()
  const { matching } = preview, { same, chosen, main } = matchedRows(preview, bank), names = namesOf(document)
  const note = mainNote(preview, bank)
  const group = (rows: typeof same, canChange = true) => rows.map(({ accountId, name, rows: pots }) => <div key={accountId} className="setup-group">
    <h3 className="pot-group">{name}</h3>
    <ul className="setup-rows card">{pots.map(pot => <li key={pot.potId}><span><strong>{pot.name}</strong><span className="supporting">{pot.meta}</span></span>
      {canChange && <button type="button" className="button button--quiet" aria-label={`Change, ${pot.name}`} onClick={() => setChanging(pot.match)}>Change</button>}</li>)}</ul>
  </div>)
  const goOn = () => {
    setTried(true)
    if (matching.blocks.length) goToAsk(matching.blocks)
    else if (matching.links.length) go(afterMatching(preview))
  }
  return <>
    <Head title="Match your pots" lede={matchIntro(preview, bank)}/>
    <Questions questions={matching.questions}>{question => <Ask key={question.key} question={question} where={names.get(question.accountId)} bank={bank} isWrong={tried && matching.blocks.includes(question.key)} onAnswer={choice => change(answerMatch(draft, question, choice))}/>}</Questions>
    {chosen.length > 0 && <section className="setup-section"><h2 className="section-title">Your choices</h2>{group(chosen)}</section>}
    {same.length > 0 && <section className="setup-section"><h2 className="section-title">Same name in both</h2>{group(same)}</section>}
    {main.length > 0 ? <section className="setup-section"><h2 className="section-title">Main balance</h2>{group(main, false)}{note && <p className="supporting">{note}</p>}</section>
      : note && <p className="supporting">{note}</p>}
    {tried && !matching.blocks.length && !matching.links.length && <FieldError alert>{NOTHING_MATCHED}</FieldError>}
    <Actions main={<button type="button" className="button button--primary" onClick={goOn}>Confirm matches</button>} quiet={<button type="button" className="button button--quiet" onClick={onBack}>Back</button>}/>
    {changing && <ChangeMatch pot={changing} where={names.get(changing.accountId) ?? ''} bank={bank} onClose={() => setChanging(undefined)} onSave={choice => { change(chooseMatch(draft, changing.potId, choice)); setChanging(undefined) }}/>}
  </>
}

function ChangeMatch({ pot, where, bank, onClose, onSave }: { pot: MatchedPot; where: string; bank: string; onClose: () => void; onSave: (choice: string) => void }) {
  const [choice, setChoice] = useState(pot.sourceId ?? 'typed'), name = useId(), ask = `Which ${bank} pot is ${pot.name} in ${where}?`
  return <Sheet className="north-foundation setup-sheet" title={`Match ${pot.name}`} onClose={onClose} footer={<>
    <button type="button" className="button button--quiet" onClick={onClose}>Cancel</button>
    <button type="button" className="button button--primary" onClick={() => onSave(choice)}>Save</button>
  </>}>
    <fieldset className="setup-change"><legend>{ask}</legend><Answers name={name} options={pot.choices} answer={choice} onAnswer={setChoice}/></fieldset>
  </Sheet>
}

// ——— 4 · What the budget and the bank disagree on ———
export function Balances({ work: { preview, draft, saved, startedOn, go }, change, bank, today, aim }: Step & { aim?: string }) {
  const [tried, setTried] = useState(false), names = namesOf(saved), blocks = preview.blocks.balances
  useAim(aim)
  const goOn = () => {
    setTried(true)
    if (blocks.length) goToAsk(blocks)
    else go('finish')
  }
  return <>
    <Head title="Sort out balances" lede={balancesIntro(preview, bank, today, startedOn)}/>
    <Questions questions={preview.conflicts}>{conflict => <Ask key={conflict.key} question={conflict} where={conflict.accountId && names.get(conflict.accountId)} bank={bank} isWrong={tried && blocks.includes(conflict.key)}
      onAnswer={choice => change(answerConflict(draft, conflict, choice))} onSplit={() => change(answerOneAtATime(draft))}/>}</Questions>
    {preview.agree > 0 && <p className="setup-agree"><Check {...contentIcon}/>{agreeWords(preview.agree)}</p>}
    <Actions main={<button type="button" className="button button--primary" onClick={goOn}>Continue</button>} quiet={<button type="button" className="button button--quiet" onClick={() => go('match')}>Back</button>}/>
  </>
}

// ——— 5 · What Finish changes ———
export function Finish({ work: { preview, news, finish, seeAll, press, go }, bank, today, lastGoodAt, onChangeAnswer }: Step & { lastGoodAt: string; onChangeAnswer: (key: string) => void }) {
  const isChecking = finish.kind === 'checking', moving = moneyToMoveIn(preview.changes), rest = otherChanges(preview.changes), stops = stopsAsking(preview), lost = lostWords(bank, lastGoodAt, today)
  // The button keeps its place and its focus while the bank is asked, so it's marked as unavailable and not taken away.
  const button = <button type="button" className="button button--primary" aria-disabled={isChecking || undefined} onClick={press}>{isChecking ? `Checking ${bank}…` : finish.kind === 'lost' ? 'Try again' : 'Finish'}</button>
  const after = <>
    <p className="supporting">{UNDO_NOTE}</p>
    <p className="visually-hidden" role="status">{isChecking ? `Checking ${bank}…` : ''}</p>
    {finish.kind === 'lost' && <p className="setup-notice" role="status"><CircleAlert {...contentIcon}/><span><strong>{lost.title}</strong>{lost.text}</span></p>}
    {finish.kind === 'failed' && <FieldError alert>{finish.problem}</FieldError>}
  </>
  if (news) {
    const { title, lede } = newWords(bank, news.length)
    return <>
      <Head title={title} lede={lede}/>
      <Changes title="What’s new" changes={news} document={preview.document}/>
      {after}
      <Actions main={button} quiet={<button type="button" className="button button--quiet" disabled={isChecking} onClick={seeAll}>See everything again</button>}/>
    </>
  }
  return <>
    <Head title="Check and finish" lede={finishIntro(preview, bank)}/>
    <Changes title="Money to move in" changes={moving} document={preview.document} onChangeAnswer={onChangeAnswer}/>
    <Changes title={moving.length ? 'Other changes' : 'What changes'} changes={rest} document={preview.document} onChangeAnswer={onChangeAnswer}/>
    <Same changes={unchanged(preview.changes)} document={preview.document}/>
    <section className="setup-stops"><h2 className="section-title">What North stops asking for</h2><p>{stops.text}</p>{stops.still && <p className="supporting">{stops.still}</p>}</section>
    {after}
    <Actions main={button} quiet={<button type="button" className="button button--quiet" disabled={isChecking} onClick={() => go(preview.conflicts.length ? 'balances' : 'match')}>Back</button>}/>
  </>
}

// ——— After Finish ———
export function Done({ document, preview, setupId, connectionId, scope, bank, onHome, onSettings }: { document: BudgetDocument; preview: Preview; setupId: string; connectionId: string; scope: HouseholdBudgetScope; bank: string; onHome: () => void; onSettings: () => void }) {
  const { title, lede } = doneWords(preview, bank), next = nextMoves(preview, bank), undo = useUndoSetup(scope, connectionId)
  const [asking, setAsking] = useState(false), canUndo = undo.canUndo && undo.offer?.setupId === setupId
  return <>
    <div className="funnel-done-head"><Seal className="funnel-seal"/><h1 tabIndex={-1}>{title}</h1><p className="funnel-lede">{lede}</p></div>
    {next.length > 0 && <section className="setup-section"><h2 className="section-title">Next</h2><ul className="setup-rows card">{next.map(row => <li key={row.potId}><span><strong>{row.title}</strong><span className="supporting">{row.meta}</span></span></li>)}</ul></section>}
    {canUndo && <p className="supporting">{UNDO_NOTE}</p>}
    <Actions main={<button type="button" className="button button--primary" onClick={onHome}>Back to Home</button>} quiet={canUndo && <button type="button" className="button button--quiet" onClick={() => setAsking(true)}>Undo setup</button>}/>
    {asking && <UndoSetup undo={undo} bank={bank} document={document} onClose={() => setAsking(false)} onDisconnect={onSettings} onUndone={onSettings}/>}
  </>
}
