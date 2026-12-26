/** Allowlisted social fields returned by get_pet_social_profile, never private pet data. */
export interface PublicPetSocialProfile {
  id: string;
  name: string;
  photo_url: string | null;
  type: string;
  breed: string | null;
  age: string | null;
  personality_type: string | null;
  is_owner: boolean;
}