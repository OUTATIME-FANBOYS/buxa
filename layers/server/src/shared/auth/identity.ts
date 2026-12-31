/** Who the identity provider says is calling. Produced by the verifier; consumed when finding or creating our user. */
export interface Identity {
  authId: string;
  email: string;
  name: string;
  /** Supabase's assurance level for this session: aal2 once a second factor was checked. */
  aal?: string;
}
