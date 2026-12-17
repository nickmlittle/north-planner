import { AccountScreen } from './AccountScreen'

export function DocumentConflict({ onChoose }: { onChoose: (choice: 'cloud' | 'device') => void }) {
  return <AccountScreen role="dialog" aria-labelledby="conflict-title">
    <h1 id="conflict-title">Which budget should we keep?</h1>
    <p className="supporting">This account already has a saved budget, and this browser also has a different draft.</p>
    <div className="form-actions"><button className="button button--outline" onClick={() => onChoose('cloud')}>Use account version</button><button className="button button--primary" onClick={() => onChoose('device')}>Replace it with this device</button></div>
  </AccountScreen>
}
