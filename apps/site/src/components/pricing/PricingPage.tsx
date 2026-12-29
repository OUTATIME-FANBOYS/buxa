import { ButtonLink } from '@/components/shared/ButtonLink';
import type { Pricing } from '@/payload-types';

import './pricing.css';

export function PricingPage({ content }: { content: Pricing }) {
  const { heading, intro, tiers, faq } = content;

  return (
    <div className="wrap pricing">
      <header>
        <h1>{heading}</h1>
        <p>{intro}</p>
      </header>
      <ul className="pricing-tiers">
        {tiers?.map(tier => (
          <li key={tier.id} className={tier.highlighted ? 'pricing-tier pricing-tier-highlighted' : 'pricing-tier'}>
            <h2>{tier.name}</h2>
            <p>
              <strong className="pricing-price">{tier.price}</strong> {tier.period}
            </p>
            <p>{tier.description}</p>
            <ul>
              {tier.features?.map(feature => (
                <li key={feature.id}>{feature.text}</li>
              ))}
            </ul>
            <ButtonLink link={tier.cta} secondary={!tier.highlighted} />
          </li>
        ))}
      </ul>
      {faq?.length ? (
        <section aria-labelledby="faq-heading">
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
