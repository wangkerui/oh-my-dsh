/** Share one reviewed local skill to the LePal skill marketplace. */
import { useCallback, useState, type SyntheticEvent } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { shareLocalSkill, type MarketShareResult, type SkillEntry } from './api.ts'
import { ResultNotice } from './feedback.tsx'
import type { SkillExplorerKey } from './locales.ts'
import { MarketSignInPanel, useMarketAccount } from './market-sign-in.tsx'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u

/** Whether a skill review permits sharing to the marketplace. */
export function skillCanShare(skill: SkillEntry): boolean {
  return skill.writable
    && skill.path !== undefined
    && skill.review?.status === 'approved'
    && (skill.review.verdict === 'allow' || skill.review.verdict === 'allow-with-warnings')
}

/**
 * Modal form for publishing a local skill or a new version.
 * The Host re-checks the current review digest before uploading.
 */
export function ShareSkillDialog({ t, skill, cwd, onClose }: {
  readonly t: Translate
  readonly skill: SkillEntry
  readonly cwd?: string | undefined
  readonly onClose: () => void
}) {
  const account = useMarketAccount(t)
  const [version, setVersion] = useState('1.0.0')
  const [title, setTitle] = useState('')
  const [changelog, setChangelog] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<MarketShareResult>()
  const versionValid = SEMVER_PATTERN.test(version.trim())
  const submit = useCallback(async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault()
    if (busy || result !== undefined || skill.path === undefined) return
    setBusy(true)
    setError('')
    try {
      const shared = await shareLocalSkill({
        name: skill.name,
        path: skill.path,
        ...(cwd === undefined ? {} : { cwd }),
        version,
        ...(title.trim() === '' ? {} : { title: title.trim() }),
        ...(changelog.trim() === '' ? {} : { changelog: changelog.trim() }),
      })
      setResult(shared)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('market.share.failed'))
    } finally {
      setBusy(false)
    }
  }, [busy, changelog, cwd, result, skill.name, skill.path, t, title, version])
  const onSubmit = useCallback((event: SyntheticEvent): void => { void submit(event) }, [submit])
  return <Modal open headless title={t('market.share.title')} onClose={onClose} className={css.marketDialog as string}>
    <form className={css.marketDialogBody} onSubmit={onSubmit} aria-busy={busy}>
      <header className={css.marketDialogHeader}>
        <div>
          <h2 className={css.marketDialogTitle}>{t('market.share.title')}</h2>
          <p className={css.formSectionHint}>{t('market.share.intro')}</p>
        </div>
        <Button variant="ghost" size="sm" type="button" onClick={onClose}>{t('market.share.close')}</Button>
      </header>
      <dl className={css.review}>
        <div className={css.reviewRow}><dt>{t('form.name')}</dt><dd>{skill.name}</dd></div>
        <div className={css.reviewRow}><dt>{t('form.description')}</dt><dd>{skill.description}</dd></div>
      </dl>
      {account.state?.signedIn === true ? <>
        {result === undefined ? <>
          <div className={css.field}>
            <label className={css.fieldControl}>
              <span className={css.fieldLabel}>{t('market.share.version')}</span>
              <input value={version} onChange={(event) => { setVersion(event.target.value) }} required
                aria-invalid={!versionValid}
                placeholder="1.0.0" autoComplete="off" spellCheck={false} disabled={busy} />
            </label>
            <span className={css.fieldHint} role={versionValid ? undefined : 'alert'}>
              {t(versionValid ? 'market.share.versionHint' : 'market.share.versionInvalid')}
            </span>
          </div>
          <div className={css.field}>
            <label className={css.fieldControl}>
              <span className={css.fieldLabel}>{t('market.share.displayTitle')}</span>
              <input value={title} onChange={(event) => { setTitle(event.target.value) }} maxLength={120}
                placeholder={skill.name} disabled={busy} />
            </label>
            <span className={css.fieldHint}>{t('market.share.displayTitleHint')}</span>
          </div>
          <div className={css.field}>
            <label className={css.fieldControl}>
              <span className={css.fieldLabel}>{t('market.share.changelog')}</span>
              <textarea value={changelog} onChange={(event) => { setChangelog(event.target.value) }} rows={4}
                maxLength={2000} placeholder={t('market.share.changelogPlaceholder')} disabled={busy} />
            </label>
          </div>
          {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
          <div className={css.formActions}>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{t('form.cancel')}</Button>
            <span className={css.actionSpacer} />
            <Button type="submit" variant="primary" disabled={busy || !versionValid}>
              {busy ? t('market.share.sharing') : t('market.share.submit')}
            </Button>
          </div>
        </> : <ResultNotice tone="success" title={t('market.share.success')}
          description={(result.created ? t('market.share.created') : t('market.share.versionPublished'))
            .replace('{skill}', `${result.skill.name}@${result.skill.latestVersion}`)}
          action={<Button type="button" size="sm" variant="outline" onClick={onClose}>
            {t('market.share.close')}
          </Button>} />}
      </> : <MarketSignInPanel t={t} account={account} />}
    </form>
  </Modal>
}
