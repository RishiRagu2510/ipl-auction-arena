// Server data the screens share, cached by TanStack Query.
import { ApiFailure } from '@arena/sdk';
import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: Infinity });
export const useFranchises = () =>
  useQuery({
    queryKey: ['franchises'],
    queryFn: async () => (await api.franchises()).franchises,
    staleTime: Infinity,
  });
/** The signed-in person, or null when nobody is signed in. */
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.me();
      } catch (e) {
        if (e instanceof ApiFailure && e.status === 401) return null;
        throw e;
      }
    },
  });
