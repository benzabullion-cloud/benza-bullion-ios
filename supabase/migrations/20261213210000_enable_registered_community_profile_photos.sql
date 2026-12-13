-- Keep the feature switch and private storage policies. Activity eligibility is independent.
create or replace function public.benza_profile_photos_enabled()
returns boolean language sql stable security definer set search_path='' as $$
  select enabled and auth.uid() is not null
    and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
  from benza_product_private.feature_settings where feature='profile_photos';
$$;
