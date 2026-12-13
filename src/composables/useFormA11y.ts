import { onMounted, onUnmounted, type Ref } from 'vue'

/**
 * Implements `:user-invalid` fallback via WeakMap + aria-invalid / aria-describedby sync
 * and a shared polite live-region announcer, following modern-web-guidance.
 */
export function useFormA11y(formRef: Ref<HTMLFormElement | null>) {
  const dirtyState = new WeakMap<Element, { hasInteracted: boolean; hasBlurred: boolean }>()
  const flagged = new WeakSet<Element>()
  const announced = new WeakSet<Element>()
  const supportsUserInvalid =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('selector(:user-invalid)')

  let announcer: HTMLDivElement | null = null
  let announceTimer: number | undefined

  const linkError = (el: HTMLElement, shown: boolean) => {
    const errorId = el.dataset.error
    if (!errorId) return
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId)
    if (shown) ids.push(errorId)
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '))
    else el.removeAttribute('aria-describedby')
  }

  const announceError = (el: HTMLElement) => {
    const errorId = el.dataset.error
    if (!errorId || !announcer) return
    const errorEl = document.getElementById(errorId)
    if (!errorEl) return
    const text = errorEl.textContent?.replace(/\s+/g, ' ').trim() || ''
    window.clearTimeout(announceTimer)
    announcer.textContent = ''
    announceTimer = window.setTimeout(() => {
      if (announcer) announcer.textContent = text
    }, 450)
  }

  const syncControl = (el: EventTarget | null, announce = false) => {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) {
      return
    }
    const invalid = supportsUserInvalid
      ? el.matches(':user-invalid')
      : el.classList.contains('user-invalid-fallback')

    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el)
        announced.add(el)
      }
      el.setAttribute('aria-invalid', 'true')
      linkError(el, true)
      flagged.add(el)
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false')
      linkError(el, false)
      flagged.delete(el)
      announced.delete(el)
    }
  }

  const handleFallback = (event: Event) => {
    if (supportsUserInvalid) return
    const target = event.target
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) {
      return
    }
    if (event.type === 'invalid') {
      dirtyState.set(target, { hasInteracted: true, hasBlurred: true })
      target.classList.toggle('user-invalid-fallback', !target.validity.valid)
      target.classList.toggle('user-valid-fallback', target.validity.valid)
      return
    }
    if (event.type === 'input' || event.type === 'change') {
      const st = dirtyState.get(target) || { hasInteracted: false, hasBlurred: false }
      st.hasInteracted = true
      dirtyState.set(target, st)
      if (st.hasBlurred) {
        target.classList.toggle('user-invalid-fallback', !target.validity.valid)
        target.classList.toggle('user-valid-fallback', target.validity.valid)
      }
    } else if (event.type === 'blur') {
      const st = dirtyState.get(target) || { hasInteracted: false, hasBlurred: false }
      st.hasBlurred = true
      dirtyState.set(target, st)
      if (st.hasInteracted) {
        target.classList.toggle('user-invalid-fallback', !target.validity.valid)
        target.classList.toggle('user-valid-fallback', target.validity.valid)
      }
    }
  }

  const onBlur = (e: Event) => {
    handleFallback(e)
    syncControl(e.target, true)
  }
  const onInput = (e: Event) => {
    handleFallback(e)
    syncControl(e.target, false)
  }
  const onChange = (e: Event) => {
    handleFallback(e)
    syncControl(e.target, true)
  }
  const onInvalid = (e: Event) => {
    handleFallback(e)
    if (e.target instanceof Element) announced.add(e.target)
    syncControl(e.target, false)
  }

  onMounted(() => {
    announcer = document.createElement('div')
    announcer.setAttribute('aria-live', 'polite')
    announcer.className = 'visually-hidden'
    document.body.append(announcer)

    const form = formRef.value
    if (!form) return
    form.querySelectorAll('input, select, textarea').forEach((el) => {
      el.setAttribute('aria-invalid', 'false')
    })
    form.addEventListener('blur', onBlur, true)
    form.addEventListener('input', onInput)
    form.addEventListener('change', onChange, true)
    form.addEventListener('invalid', onInvalid, true)
  })

  onUnmounted(() => {
    window.clearTimeout(announceTimer)
    announcer?.remove()
    const form = formRef.value
    if (!form) return
    form.removeEventListener('blur', onBlur, true)
    form.removeEventListener('input', onInput)
    form.removeEventListener('change', onChange, true)
    form.removeEventListener('invalid', onInvalid, true)
  })
}

/**
 * Light-dismiss fallback for browsers without native <dialog closedby="any">
 */
export function attachDialogLightDismiss(dialog: HTMLDialogElement, onClose?: () => void) {
  const onDialogClose = () => {
    dialog.returnValue = ''
    onClose?.()
  }
  dialog.addEventListener('close', onDialogClose)

  if ('closedBy' in HTMLDialogElement.prototype) {
    return () => dialog.removeEventListener('close', onDialogClose)
  }

  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  let pressedOutside = false
  const onPointerDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e)
  }
  const onPointerUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e) && dialog.open) {
      dialog.close()
    }
    pressedOutside = false
  }
  dialog.addEventListener('pointerdown', onPointerDown)
  dialog.addEventListener('pointerup', onPointerUp)

  return () => {
    dialog.removeEventListener('close', onDialogClose)
    dialog.removeEventListener('pointerdown', onPointerDown)
    dialog.removeEventListener('pointerup', onPointerUp)
  }
}
