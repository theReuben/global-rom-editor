import ReactDOM from 'react-dom/client'
import { App } from './App'
import './studio.css'

ReactDOM.createRoot(document.getElementById('root')!).render(<App />)

// In a browser, keep working offline after the first visit.
if ('serviceWorker' in navigator && !import.meta.env.DEV && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(() => {})
