/** Changelog settings page: released versions with their user-visible points. */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ENTRIES } from './entries.ts'
import css from './ChangelogSection.module.css'

/**
 * Render the release timeline, newest first.
 * @param props - section runtime share and localized copy.
 * @returns the section element tree.
 */
export function ChangelogSection({ t }: PropsRuntime<'settings.section'> & PropsLocale<'changelog'>) {
  return <section className={css.section} aria-label={t('page.title')}>
    <header className={css.header}>
      <h2 className={css.title}>{t('page.title')}</h2>
      <p className={css.intro}>{t('page.description')}</p>
    </header>
    <ol className={css.entries}>
      {ENTRIES.map((entry, index) => <li key={entry.version} className={css.entry}>
        <article aria-labelledby={`changelog-${entry.version}`}>
          <header className={css.release}>
            <h3 id={`changelog-${entry.version}`} className={css.version}>{entry.version}</h3>
            {index === 0 && <span className={css.latest}>{t('badge.latest')}</span>}
            <span className={css.date}>{t('released')} <time dateTime={entry.releasedAt}>{entry.releasedAt}</time></span>
          </header>
          {entry.groups.map(group => <section key={group.title} className={css.group}>
            <h4 className={css.groupTitle}>{t(group.title)}</h4>
            <ul className={css.items}>
              {group.items.map(item => <li key={item} className={css.item}>{t(item)}</li>)}
            </ul>
          </section>)}
        </article>
      </li>)}
    </ol>
  </section>
}
