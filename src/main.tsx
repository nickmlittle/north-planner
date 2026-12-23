// First, so a local review's staged day is in place before anything reads the date.
import './reviewClock'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './fonts/fonts.css'
import './foundation-components.css'
import { registerServiceWorker } from './registerServiceWorker'
import { keepBankReturn } from './state/bankReturn'

const root = document.getElementById('root')
if (!root) throw new Error('Application root element is missing')

keepBankReturn()
createRoot(root).render(<StrictMode><App /></StrictMode>)
registerServiceWorker()
