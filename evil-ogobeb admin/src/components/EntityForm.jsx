import { useState } from 'react'
import { Drawer, Button, useToast } from './ui.jsx'
import { mediaKind } from '../lib/storage.js'
import SvgaPlayer from './SvgaPlayer.jsx'
import SvgPreview from './SvgPreview.jsx'
import UserPicker from './UserPicker.jsx'

/* type: 'image' field — uploads immediately on file pick via f.onUpload(file) =>
   url, then stores the returned URL as the field's value (same as any other
   field). Shows an image/video preview once a value exists; f.accept sets the
   file picker filter (defaults to plain images). */
function ImageUploadField({ value, onChange, onUpload, fills, onFill, onBusy, accept = 'image/*', clearable = false, fit = 'cover' }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('Uploading…')
    setError('')
    onBusy?.(1)
    try {
      const url = await onUpload(file)
      onChange(url)
      if (fills) {
        // another field is worked out from this file (a gift's still picture): never leave the old file's value behind
        setBusy(fills.label)
        onFill(fills.field, '')
        try {
          onFill(fills.field, await fills.make(file, url))
        } catch (err) {
          setError(`${fills.failed} ${err?.message || ''}`.trim())
        }
      }
    } catch (err) {
      setError(err?.message || 'Upload failed')
    } finally {
      setBusy('')
      onBusy?.(-1)
    }
  }
  const kind = mediaKind(value)
  return (
    <div className="vstack" style={{ gap: 8 }}>
      {value && kind === 'video' && (
        <video src={value} autoPlay loop muted playsInline style={{ width: '100%', maxHeight: 140, objectFit: 'cover', borderRadius: 8 }} />
      )}
      {value && kind === 'image' && (
        <img src={value} alt="" style={{ width: '100%', maxHeight: 140, objectFit: fit, borderRadius: 8 }} />
      )}
      {value && kind === 'svg' && (
        <div style={{ display: 'grid', placeItems: 'center', background: 'var(--surface-2, #0001)', borderRadius: 8, padding: 8 }}>
          <SvgPreview url={value} style={{ maxWidth: '100%', maxHeight: 140, objectFit: 'contain' }} fallback={<span className="muted" style={{ fontSize: 12.5 }}>SVG uploaded (preview unavailable).</span>} />
        </div>
      )}
      {value && kind === 'svga' && (
        <div style={{ display: 'grid', placeItems: 'center', background: 'var(--surface-2, #0001)', borderRadius: 8, padding: 8 }}>
          <SvgaPlayer url={value} size={140} fallback={<span className="muted" style={{ fontSize: 12.5 }}>SVGA uploaded (preview unavailable).</span>} />
        </div>
      )}
      {value && kind === 'audio' && (
        <audio src={value} controls preload="none" style={{ width: '100%' }} />
      )}
      {value && kind === 'other' && (
        <div className="muted" style={{ fontSize: 12.5 }}>File uploaded (no in-browser preview for this format).</div>
      )}
      <label className="btn" style={{ cursor: busy ? 'default' : 'pointer', textAlign: 'center' }}>
        {busy || (value ? 'Replace file' : 'Upload file')}
        <input type="file" accept={accept} onChange={pick} disabled={!!busy} style={{ display: 'none' }} />
      </label>
      {value && clearable && !busy && (
        <button type="button" className="btn" onClick={() => onChange('')}>Remove file</button>
      )}
      {error && <span style={{ color: 'var(--danger)', fontSize: 12 }}>{error}</span>}
    </div>
  )
}

/* Schema-driven form rendered inside a Drawer.
   fields: [{ name, label, type: text|email|number|select|picker|textarea|toggle|image, options?, required?, hint?, full?, placeholder?, autoComplete?, onUpload?, clearable?, step?, min?, max?, onSearch?, limit? }]
   type: 'picker' is a type-to-search list (UserPicker): give it `options` ({ value, label, search }) or `onSearch` (async (text) => options) to search the
   database as you type (a stable function, defined outside the component); the stored value is the picked option's `value`.
   type: 'image' needs onUpload: (file) => Promise<url> (it also carries sounds: pass an audio `accept`;
   `clearable` adds a "Remove file" button). step / min / max are for number fields; `fit: 'contain'` shows a picture whole.
   An image field may carry `fills: { field, label, failed, make(file, url) }`: after the upload, `field` is set to what `make` returns
   (Save stays off until then). `label` shows while it works, `failed` if it can't.
   onSubmit(values): optional async persister. If given, its result drives success/error;
   without it the form just toasts (used by screens still on mock data). */
export default function EntityForm({ title, fields, initial = {}, onClose, onSubmit, onChange, submitLabel = 'Save', savedMessage }) {
  const [values, setValues] = useState(() => {
    const v = { ...initial }
    fields.forEach((f) => { if (v[f.name] === undefined) v[f.name] = f.type === 'toggle' ? false : '' })
    return v
  })
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [error, setError] = useState('')
  const toast = useToast()
  const set = (n, val) => { setValues((s) => ({ ...s, [n]: val })); onChange?.(n, val) }

  const submit = async () => {
    setError('')
    const missing = fields.find((f) => f.required && !String(values[f.name] ?? '').trim())
    if (missing) { setError(`${missing.label} is required`); return }
    if (!onSubmit) {
      toast(savedMessage || `${title.replace(/^Add |^Edit /, '')} saved`)
      onClose()
      return
    }
    setBusy(true)
    try {
      await onSubmit(values)
      toast(savedMessage || 'Saved')
      onClose()
    } catch (e) {
      setError(e?.message || 'Could not save — please try again')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" icon={busy || uploading ? 'refresh' : 'check'} onClick={submit} disabled={busy || uploading > 0}>
          {busy ? 'Saving…' : uploading > 0 ? 'Please wait…' : submitLabel}
        </Button>
      </>}
    >
      {error && (
        <div className="badge badge--danger" style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 14 }}>{error}</div>
      )}
      <div className="form-grid">
        {fields.map((f) => (f.type === 'section' ? (
          <div className="field full" key={f.name}>
            <h4 style={{ margin: '10px 0 0', fontSize: 13.5 }}>{f.label}</h4>
            {f.hint && <span className="hint">{f.hint}</span>}
          </div>
        ) : (
          <div className={`field${f.full ? ' full' : ''}`} key={f.name}>
            {f.type !== 'toggle' && (
              <label>{f.label} {f.required && <span className="req">*</span>}</label>
            )}
            {f.type === 'image' ? (
              <ImageUploadField value={values[f.name]} onChange={(url) => set(f.name, url)} onUpload={f.onUpload} accept={f.accept} clearable={f.clearable} fit={f.fit}
                fills={f.fills} onFill={set} onBusy={(step) => setUploading((n) => n + step)} />
            ) : f.type === 'picker' ? (
              <UserPicker options={f.options || []} onSearch={f.onSearch} value={values[f.name]} onChange={(v) => set(f.name, v)} placeholder={f.placeholder} limit={f.limit} />
            ) : f.type === 'select' ? (
              <select className="select" value={values[f.name]} onChange={(e) => set(f.name, e.target.value)}>
                <option value="">Select…</option>
                {f.options.map((o) => {
                  const val = typeof o === 'object' ? o.value : o
                  const lbl = typeof o === 'object' ? o.label : o
                  return <option key={val} value={val}>{lbl}</option>
                })}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea className="textarea" placeholder={f.placeholder} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />
            ) : f.type === 'toggle' ? (
              <div className="toggle-row" style={{ padding: 0, border: 0 }}>
                <div>
                  <div className="t-title">{f.label}</div>
                  {f.hint && <div className="t-desc">{f.hint}</div>}
                </div>
                <label className="toggle">
                  <input type="checkbox" checked={!!values[f.name]} onChange={(e) => set(f.name, e.target.checked)} />
                  <span className="track" /><span className="thumb" />
                </label>
              </div>
            ) : (
              <input
                className="input" type={f.type || 'text'} placeholder={f.placeholder} autoComplete={f.autoComplete}
                step={f.step} min={f.min} max={f.max}
                value={values[f.name]} onChange={(e) => set(f.name, e.target.value)}
              />
            )}
            {f.hint && f.type !== 'toggle' && <span className="hint">{f.hint}</span>}
          </div>
        )))}
      </div>
    </Drawer>
  )
}
