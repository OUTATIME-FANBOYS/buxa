import { describe, expect, it } from 'vitest';
import { PostCampMessageInputSchema } from './messages';

const CLASS = '11111111-1111-4111-8111-111111111111';
const valid = {
  title: 'Bring a hat',
  body: 'Sunscreen and a hat for the field trip on Thursday.',
  audience: { kind: 'role', value: 'guardian' },
};

describe('PostCampMessageInputSchema', () => {
  it('accepts a role message and a class message', () => {
    expect(PostCampMessageInputSchema.safeParse(valid).success).toBe(true);
    expect(PostCampMessageInputSchema.safeParse({ ...valid, audience: { kind: 'class', value: CLASS } }).success).toBe(
      true,
    );
  });

  it('trims the title and the body', () => {
    const parsed = PostCampMessageInputSchema.parse({ ...valid, title: '  Hi  ', body: '  Hello  ' });
    expect(parsed.title).toBe('Hi');
    expect(parsed.body).toBe('Hello');
  });

  it('accepts a title of exactly 120 characters and a body of exactly 2000', () => {
    expect(PostCampMessageInputSchema.safeParse({ ...valid, title: 'a'.repeat(120) }).success).toBe(true);
    expect(PostCampMessageInputSchema.safeParse({ ...valid, body: 'b'.repeat(2000) }).success).toBe(true);
  });

  it('refuses a title over 120 characters and a body over 2000', () => {
    expect(PostCampMessageInputSchema.safeParse({ ...valid, title: 'a'.repeat(121) }).success).toBe(false);
    expect(PostCampMessageInputSchema.safeParse({ ...valid, body: 'b'.repeat(2001) }).success).toBe(false);
  });

  it('refuses an empty or blank title and body', () => {
    expect(PostCampMessageInputSchema.safeParse({ ...valid, title: '   ' }).success).toBe(false);
    expect(PostCampMessageInputSchema.safeParse({ ...valid, body: '' }).success).toBe(false);
  });

  it('refuses a title that spans lines', () => {
    expect(PostCampMessageInputSchema.safeParse({ ...valid, title: 'One\nTwo' }).success).toBe(false);
  });

  it('refuses HTML and markup in the title or the body', () => {
    const htmlBodies = ['<b>bold</b>', 'Click <a href="x">here</a>', '<script>alert(1)</script>', 'a > b'];
    for (const body of htmlBodies) {
      const result = PostCampMessageInputSchema.safeParse({ ...valid, body });
      expect(result.success, body).toBe(false);
    }
    expect(PostCampMessageInputSchema.safeParse({ ...valid, title: '<img src=x>' }).success).toBe(false);
  });

  it('keeps line breaks in the body (plain text)', () => {
    const parsed = PostCampMessageInputSchema.parse({ ...valid, body: 'Line one\nLine two' });
    expect(parsed.body).toBe('Line one\nLine two');
  });

  it('refuses an audience that is not a known role or a class id', () => {
    expect(PostCampMessageInputSchema.safeParse({ ...valid, audience: { kind: 'role', value: 'admin' } }).success).toBe(
      false,
    );
    expect(
      PostCampMessageInputSchema.safeParse({ ...valid, audience: { kind: 'class', value: 'maths' } }).success,
    ).toBe(false);
    expect(
      PostCampMessageInputSchema.safeParse({ ...valid, audience: { kind: 'everyone', value: 'all' } }).success,
    ).toBe(false);
  });
});
