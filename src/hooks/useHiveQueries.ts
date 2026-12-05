import { useQuery } from "@tanstack/react-query";
import * as api from "../lib/hive-api";
import { useWallet } from "./useWallet";
export const useGameQuery = () =>
  useQuery({
    queryKey: ["hive", "game"],
    queryFn: api.getGame,
    refetchInterval: 6000,
    staleTime: 2000,
  });
export const useAccountQuery = () => {
  const { address } = useWallet();
  return useQuery({
    queryKey: ["hive", "account", address],
    queryFn: () => api.getAccount(address!),
    enabled: !!address,
    refetchInterval: 12000,
    staleTime: 2000,
  });
};
export const useActivityQuery = () =>
  useQuery({
    queryKey: ["hive", "activity"],
    queryFn: api.getActivity,
    refetchInterval: 30000,
    staleTime: 10000,
  });
export const useMinersQuery = (period = "All time") =>
  useQuery({
    queryKey: ["hive", "miners", period],
    queryFn: () => api.getMiners(period),
    refetchInterval: 60000,
    staleTime: 30000,
  });
export const useProtocolQuery = () =>
  useQuery({
    queryKey: ["hive", "protocol"],
    queryFn: api.getProtocol,
    refetchInterval: 30000,
    staleTime: 10000,
  });
export const useProfileRoundsQuery = (address: string) =>
  useQuery({
    queryKey: ["hive", "profile", address],
    queryFn: () => api.getProfileRounds(address),
    enabled: !!address,
    refetchInterval: 30000,
    staleTime: 15000,
  });
export const useRoundEntryQuery = (roundId: number) => {
  const { address } = useWallet();
  return useQuery({
    queryKey: ["hive", "round-entry", roundId, address],
    queryFn: () => api.getRoundEntry(BigInt(roundId), address!),
    enabled: !!address && roundId > 0,
    refetchInterval: 6000,
    staleTime: 2000,
  });
};
