import { useEffect, useRef } from 'react'

// Escape closes, focus moves into the dialog and back to where it was, Tab stays inside.
// onDialog: focus starts on the dialog itself (give it tabIndex -1), for one that begins with a link instead of a field.
export function useDialog(onClose, busy, onDialog = false) {
  const start = useRef(onDialog)
  const dialogRef = useRef(null)
  const current = useRef({ onClose, busy })
  useEffect(() => { current.current = { onClose, busy } }, [onClose, busy])
  useEffect(() => {
    const previousFocus = document.activeElement
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const focusable = () => [...dialog.querySelectorAll('button, input, select, textarea, a[href]')]
      .filter(element => !element.matches(':disabled') && element.getClientRects().length > 0)
    ;((!start.current && focusable()[0]) || dialog).focus()
    function handleKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!current.current.busy) current.current.onClose()
      }
      if (event.key !== 'Tab') return
      const elements = focusable()
      if (!elements.length) { event.preventDefault(); return }
      const first = elements[0], last = elements[elements.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus()
    }
  }, [])
  return dialogRef
}
