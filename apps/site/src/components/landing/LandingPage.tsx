import { ButtonLink } from '@/components/shared/ButtonLink';
import type { Landing } from '@/payload-types';

import './landing.css';

export function LandingPage({ content }: { content: Landing }) {
  const { hero, features, callToAction } = content;
  const image = typeof hero?.image === 'object' ? hero.image : null;

  return (
    <div className="wrap landing">
      <section className="landing-hero">
        <h1>{hero?.heading}</h1>
        <p>{hero?.subheading}</p>
        <div className="landing-actions">
          <ButtonLink link={hero?.primaryCta} />
          <ButtonLink link={hero?.secondaryCta} secondary />
        </div>
        {image?.url ? (
          <img src={image.url} alt={image.alt} width={image.width ?? undefined} height={image.height ?? undefined} />
        ) : null}
      </section>
      <section id="features" aria-label="Features">
        <ul className="landing-features">
          {features?.map(feature => (
            <li key={feature.id}>
              <h2>{feature.title}</h2>
              <p>{feature.description}</p>
            </li>
          ))}
        </ul>
      </section>
      {callToAction?.heading ? (
        <section className="landing-cta">
          <h2>{callToAction.heading}</h2>
          <p>{callToAction.body}</p>
          <ButtonLink link={callToAction.button} />
        </section>
      ) : null}
    </div>
  );
}
