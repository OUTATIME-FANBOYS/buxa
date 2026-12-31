import { ButtonLink } from '@/components/shared/ButtonLink';
import type { Pricing } from '@/payload-types';

import './pricing.css';

type Tier = NonNullable<Pricing['tiers']>[number];

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const count = new Intl.NumberFormat('en-US');

export function PricingPage({ content }: { content: Pricing }) {
  const { heading, intro, badge, savingNote, limitsNote, largerCamps, planned, faq } = content;
  const tiers = content.tiers ?? [];

  return (
    <div className="wrap pricing">
      <header className="pricing-header">
        {badge ? <p className="pricing-badge">{badge}</p> : null}
        <h1>{heading}</h1>
        {intro ? <p className="pricing-intro">{intro}</p> : null}
      </header>

      <section aria-label="Plans" className="pricing-plans">
        {/* Plain radios: the arrow keys work, and the stylesheet switches the prices without any script. */}
        <fieldset className="pricing-billing">
          <legend className="pricing-sr">Billing period</legend>
          <input type="radio" name="billing" id="billing-yearly" defaultChecked />
          <label htmlFor="billing-yearly">Yearly</label>
          <input type="radio" name="billing" id="billing-monthly" />
          <label htmlFor="billing-monthly">Monthly</label>
        </fieldset>
        {savingNote ? <p className="pricing-saving">{savingNote} by paying yearly</p> : null}

        <ul className="pricing-tiers">
          {tiers.map(tier => (
            <Plan key={tier.id} tier={tier} />
          ))}
        </ul>

        <div className="pricing-notes">
          {limitsNote ? <p>{limitsNote}</p> : null}
          {largerCamps?.text ? (
            <p>
              {largerCamps.text}{' '}
              {largerCamps.contact?.label && largerCamps.contact.href ? (
                <a href={largerCamps.contact.href}>{largerCamps.contact.label}</a>
              ) : null}
            </p>
          ) : null}
        </div>
      </section>

      <Comparison tiers={tiers} rows={content.comparison ?? []} />

      {planned?.length ? (
        <section aria-labelledby="planned-heading">
          <h2 id="planned-heading">Planned, not built yet</h2>
          <p className="pricing-quiet">None of these is in any plan today.</p>
          <ul className="pricing-planned">
            {planned.map(item => (
              <li key={item.id}>{item.text}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {faq?.length ? (
        <section aria-labelledby="faq-heading" className="pricing-questions">
          <h2 id="faq-heading">Questions</h2>
          {faq.map(item => (
            <details key={item.id} className="pricing-faq">
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function Plan({ tier }: { tier: Tier }) {
  const nameId = `plan-${tier.id}`;

  return (
    <li className={tier.highlighted ? 'pricing-tier pricing-tier-highlighted' : 'pricing-tier'}>
      <div>
        <h2 id={nameId}>{tier.name}</h2>
        <p className="pricing-quiet">{tier.description}</p>
      </div>

      <div className="pricing-when-yearly">
        <p className="pricing-amount">
          <strong>{usd.format(tier.yearlyPrice)}</strong> a month
        </p>
        <p className="pricing-quiet">
          Billed yearly, {usd.format(tier.yearlyPrice * 12)}. Or {usd.format(tier.monthlyPrice)} month to month.
        </p>
      </div>
      <div className="pricing-when-monthly">
        <p className="pricing-amount">
          <strong>{usd.format(tier.monthlyPrice)}</strong> a month
        </p>
        <p className="pricing-quiet">
          Month to month. Or {usd.format(tier.yearlyPrice)} a month billed yearly, {usd.format(tier.yearlyPrice * 12)}.
        </p>
      </div>

      <dl className="pricing-limits">
        <div>
          <dt>Campers a year</dt>
          <dd>{count.format(tier.campers)}</dd>
        </div>
        <div>
          <dt>Staff logins</dt>
          <dd>{count.format(tier.staffLogins)}</dd>
        </div>
      </dl>

      <div className="pricing-action">
        <ButtonLink link={tier.cta} secondary={!tier.highlighted} />
      </div>

      <div className="pricing-features">
        <p>{tier.featuresLead}</p>
        <ul aria-labelledby={nameId}>
          {tier.features?.map(feature => (
            <li key={feature.id}>{feature.text}</li>
          ))}
          {tier.assistantQuestions ? <li>{count.format(tier.assistantQuestions)} Ask Buxa questions a month</li> : null}
        </ul>
        {tier.notIncluded ? <p className="pricing-quiet">{tier.notIncluded}</p> : null}
      </div>
    </li>
  );
}

function Comparison({ tiers, rows }: { tiers: Tier[]; rows: NonNullable<Pricing['comparison']> }) {
  if (!tiers.length) {
    return null;
  }

  return (
    <section aria-labelledby="compare-heading">
      <h2 id="compare-heading">Compare plans</h2>
      <table className="pricing-table">
        <thead>
          <tr>
            <td />
            {tiers.map(tier => (
              <th key={tier.id} scope="col">
                {tier.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Campers a year</th>
            {tiers.map(tier => (
              <td key={tier.id}>{count.format(tier.campers)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Staff logins</th>
            {tiers.map(tier => (
              <td key={tier.id}>{count.format(tier.staffLogins)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Parents and families</th>
            <td colSpan={tiers.length}>Unlimited on every plan</td>
          </tr>
          {rows.map(row => (
            <tr key={row.id}>
              <th scope="row">{row.feature}</th>
              {tiers.map((tier, index) => (
                <td key={tier.id}>{index + 1 >= row.fromPlan ? <Included /> : <Excluded />}</td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope="row">Ask Buxa questions a month</th>
            {tiers.map(tier => (
              <td key={tier.id}>{tier.assistantQuestions ? count.format(tier.assistantQuestions) : <Excluded />}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function Included() {
  return (
    <>
      <svg className="pricing-tick" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
        <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      <span className="pricing-sr">Included</span>
    </>
  );
}

function Excluded() {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="pricing-sr">Not included</span>
    </>
  );
}
