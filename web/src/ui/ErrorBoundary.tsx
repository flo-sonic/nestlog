import { Component, type ErrorInfo, type ReactNode } from 'react'
import { t } from '../i18n'
import { reportError } from '../data/errors'

/** Catches a crash while drawing a screen, reports it, and offers a reload instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError('app', error, info.componentStack ?? undefined)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="center">
        <p className="error-box">{t('Something went wrong. The problem has been reported.')}</p>
        <button className="btn primary" onClick={() => location.reload()}>{t('Reload')}</button>
      </div>
    )
  }
}
