import { ButtonLink } from '@/components/shared/ButtonLink';
import type { Landing } from '@/payload-types';

import './landing.css';
import { mockups, PickupMock } from './mockups';

export function LandingPage({ content }: { content: Landing }) {
  const { hero, features, illustrationNote, callToAction } = content;
  const image = typeof hero?.image === 'object' ? hero.image : null;

  return (
    <div className="wrap landing">
      <section className="landing-hero">
        <div>
          <h1>{hero?.heading}</h1>
          <p className="landing-lead">{hero?.subheading}</p>
          <div className="landing-actions">
            <ButtonLink link={hero?.primaryCta} />
            <ButtonLink link={hero?.secondaryCta} secondary />
          </div>
        </div>
        <figure className="landing-figure">
          {image?.url ? (
            <img src={image.url} alt={image.alt} width={image.width ?? undefined} height={image.height ?? undefined} />
          ) : (
            <PickupMock />
          )}
          <figcaption>{hero?.visualCaption}</figcaption>
        </figure>
      </section>

      <div id="features" className="landing-features">
        {features?.map(feature => {
          const Mock = feature.visual ? mockups[feature.visual] : null;

          return (
            <section key={feature.id} className="landing-feature">
              <div>
                <h2>{feature.title}</h2>
                {feature.status ? <p className="landing-status">{feature.status}</p> : null}
                <p className="landing-lead">{feature.description}</p>
                {feature.points?.length ? (
                  <ul className="landing-points">
                    {feature.points.map(point => (
                      <li key={point.id}>{point.text}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              {Mock ? (
                <figure className="landing-figure">
                  <Mock />
                  <figcaption>{illustrationNote}</figcaption>
                </figure>
              ) : null}
            </section>
          );
        })}
      </div>

      {callToAction?.heading ? (
        <section className="landing-cta">
          <div>
            <h2>{callToAction.heading}</h2>
            <p className="landing-lead">{callToAction.body}</p>
          </div>
          <ButtonLink link={callToAction.button} />
        </section>
      ) : null}
    </div>
  );
}
