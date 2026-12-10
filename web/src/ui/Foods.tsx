// Health tab: the common-allergen checklist and every food tried, from the solids entries.

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Plus, Soup } from 'lucide-react'
import { t } from '../i18n'
import { allergenChecklist, CONCERNING, foodsTried, type AllergenKey } from '../domain/foods'
import { SectionHead } from './common'
import { useSnapshot, useUi } from './context'
import { fmtDate, optionName } from './format'

const ALLERGEN_NAMES: Record<AllergenKey, string> = {
  peanut: 'Peanut', egg: 'Egg', milk: 'Cow’s milk products', wheat: 'Wheat / gluten', treeNuts: 'Tree nuts',
  soy: 'Soy', sesame: 'Sesame', fish: 'Fish', shellfish: 'Shellfish',
}

const SHOWN = 12

export function Foods() {
  const snap = useSnapshot()
  const ui = useUi()
  const [all, setAll] = useState(false)
  const foods = foodsTried(snap.events)
  const allergens = allergenChecklist(foods)
  const logFood = (food: string) => ui.openForm('solids', undefined, { type: 'solids', startedAt: Date.now(), payload: { foods: [food], firstTime: true, reaction: 'none' } })

  return (
    <>
      <section>
        <SectionHead title={t('Allergens introduced')} />
        <div className="stack">
          <div className="allergens">
            {allergens.map((a) => {
              const state = a.concerning ? 'warn' : a.count ? 'done' : 'todo'
              const Icon = a.concerning ? AlertTriangle : a.count ? CheckCircle2 : Circle
              return (
                <button key={a.key} className={`allergen ${state}`} onClick={() => logFood(t(ALLERGEN_NAMES[a.key]))}
                  aria-label={`${t(ALLERGEN_NAMES[a.key])}: ${a.concerning ? t('reaction noted') : a.count ? t('tried {n}×', { n: a.count }) : t('not tried yet')}`}>
                  <Icon size={18} />
                  <span className="grow">
                    {t(ALLERGEN_NAMES[a.key])}
                    <small>{a.concerning ? t('reaction noted') : a.count ? t('tried {n}×', { n: a.count }) : t('not tried yet')}</small>
                  </span>
                </button>
              )
            })}
          </div>
          <p className="hint">{t('Counted from the foods in your solids entries (e.g. "Erdnussmus" counts as peanut). Tap one to log it. Ask your paediatrician how and when to introduce allergens.')}</p>
        </div>
      </section>

      <section>
        <SectionHead title={t('Foods tried ({n})', { n: foods.length })}>
          <button className="link small-link" onClick={() => ui.openForm('solids')}><Plus size={16} />{t('Log solids')}</button>
        </SectionHead>
        {foods.length ? (
          <ul className="list">
            {(all ? foods : foods.slice(0, SHOWN)).map((f) => {
              const bad = f.reactions.filter((r) => CONCERNING.includes(r.reaction))
              return (
                <li key={f.key} className="event-row">
                  <div className="grow">
                    <div className="event-title">{f.name}{bad.length > 0 && <span className="pill warn">{optionName(bad[bad.length - 1].reaction)}</span>}</div>
                    <div className="event-sub small">
                      {t('first {date}', { date: fmtDate(f.first) })} · {t('{n}× in total', { n: f.count })}
                      {f.reactions.length > 0 && ` · ${f.reactions.map((r) => `${optionName(r.reaction)} ${fmtDate(r.at)}`).join(', ')}`}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="card empty"><Soup size={26} />{t('No solids logged yet.')}</div>
        )}
        {!all && foods.length > SHOWN && <button className="btn surface wide" onClick={() => setAll(true)}>{t('Show all {n}', { n: foods.length })}</button>}
      </section>
    </>
  )
}
