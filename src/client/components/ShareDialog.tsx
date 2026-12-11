import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogClose, DialogHeader } from './ui/dialog'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { Badge } from './ui/badge'
import type { ShareLink } from '../../shared/types'
import { api } from '../api'
import { Icon } from './Icon'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { Input } from './ui/input'
import { snackbarError, snackbarSuccess } from '../store/snackbar'

export function ShareDialog({
  sceneId,
  sceneTitle,
  onClose,
}: {
  sceneId: string
  sceneTitle: string
  onClose: () => void
}) {
  const [links, setLinks] = useState<ShareLink[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const [copiedEmbed, setCopiedEmbed] = useState(false)

  useEffect(() => {
    void api
      .shareLinks(sceneId)
      .then((data) => setLinks(data.links))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load sharing.'))
  }, [sceneId])

  const urlFor = (link: ShareLink) => `${location.origin}/s/${link.id}`

  async function create(permission: 'view' | 'edit') {
    setBusy(true)
    setError('')
    try {
      const result = await api.share(sceneId, permission)
      setLinks((current) =>
        current.some((link) => link.id === result.link.id) ? current : [result.link, ...current],
      )
      await navigator.clipboard?.writeText(urlFor(result.link))
      snackbarSuccess('Share link copied.')
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Could not create the link.'
      setError(text)
      snackbarError(text)
    } finally {
      setBusy(false)
    }
  }

  async function remove(link: ShareLink) {
    try {
      await api.unshare(sceneId, link.id)
      setLinks((current) => current.filter((item) => item.id !== link.id))
      snackbarSuccess('Link removed.')
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Could not remove the link.'
      setError(text)
      snackbarError(text)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-w-[560px]" aria-describedby="share-desc">
          <DialogHeader>
            <DialogTitle className="max-w-[calc(100%-2.5rem)] truncate">Share “{sceneTitle}”</DialogTitle>
          </DialogHeader>
          <DialogDescription id="share-desc" className="text-muted text-xs">
            People with the link can open this scene without an account. Edit links let guests draw;
            view links are read-only.
          </DialogDescription>
          <div className="my-4 flex flex-wrap items-stretch gap-2.5 [&_.segmented]:h-9 [&_.segmented]:min-w-[180px] [&_.segmented]:flex-1 [&_.segmented]:p-[3px]">
            <ToggleGroup type="single" value={mode} onValueChange={(v) => v && setMode(v as 'view' | 'edit')} aria-label="Link permission" className="h-9 min-w-[180px] flex-1">
              <ToggleGroupItem value="view" aria-label="View only"><Icon name="eye" size={14} /> View only</ToggleGroupItem>
              <ToggleGroupItem value="edit" aria-label="Can edit"><Icon name="edit" size={14} /> Can edit</ToggleGroupItem>
            </ToggleGroup>
            <Button type="button" disabled={busy} onClick={() => void create(mode)}>
              <Icon name="link" /> Create link
            </Button>
          </div>
          {error && <p className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive text-xs" role="alert">{error}</p>}
          <div className="flex flex-col gap-[7px]">
            {links.length === 0 && <p className="text-muted text-xs">No links yet. Create one and send it to your team.</p>}
            {links.map((link) => (
              <div key={link.id} className="flex items-center gap-1.5 rounded-[9px] border border-line px-[7px] py-[5px] [&_input]:min-w-0 [&_input]:flex-1 [&_input]:border-0 [&_input]:bg-transparent [&_input]:px-1 [&_input]:py-0.5 [&_input]:text-[11.5px] [&_input]:text-muted [&_input]:shadow-none [&_input]:outline-none">
                <Badge variant={link.permission === 'edit' ? 'edit' : 'view'}>
                  {link.permission === 'edit' ? <Icon name="edit" size={13} /> : <Icon name="lock" size={13} />}
                  {link.permission === 'edit' ? 'Can edit' : 'View only'}
                </Badge>
                <Input readOnly value={urlFor(link)} onFocus={(e) => e.target.select()} aria-label="Share link" />
                <IconButton variant="ghost" size="lg"
                  title="Copy link"
                  aria-label="Copy link"
                  onClick={() => { void navigator.clipboard?.writeText(urlFor(link)); snackbarSuccess('Copied.') }}
                >
                  <Icon name="copy" size={16} />
                </IconButton>
                <IconButton variant="ghost" size="lg" className="text-destructive hover:bg-danger-soft hover:text-destructive"
                  title="Remove link"
                  aria-label="Remove link"
                  onClick={() => void remove(link)}
                >
                  <Icon name="trash" size={16} />
                </IconButton>
              </div>
            ))}
          </div>
          {links[0] && (
            <div className="mt-4 border-t border-line pt-1.5">
              <div className="mb-1.5 flex items-center justify-between [&_h3]:m-0">
                <h3>Embed this scene</h3>
                <IconButton variant="ghost" size="sm"
                  title="Copy embed code"
                  aria-label="Copy embed code"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`<iframe src="${urlFor(links[0])}" width="800" height="500" frameborder="0"></iframe>`)
                    setCopiedEmbed(true)
                    window.setTimeout(() => setCopiedEmbed(false), 1600)
                  }}
                >
                  <Icon name={copiedEmbed ? 'check' : 'copy'} size={16} />
                </IconButton>
              </div>
              <code>{`<iframe src="${urlFor(links[0])}" width="800" height="500" frameborder="0"></iframe>`}</code>
            </div>
          )}
          <div className="mt-[18px] flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">Done</Button>
            </DialogClose>
          </div>
      </DialogContent>
    </Dialog>
  )
}
