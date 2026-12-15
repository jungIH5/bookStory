import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, Image, StyleSheet, ActivityIndicator,
  TouchableOpacity, Platform, Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, User as UserIcon, UserPlus, UserCheck, UserX, Clock, BookMarked } from 'lucide-react-native';
import { Colors, Spacing, FontSize, BorderRadius, Shadow } from '@/constants/theme';
import { usersApi, friendsApi, User, FriendshipStatus } from '@/services/api';
import { useUserStore } from '@/store/useUserStore';

function formatReadingTime(seconds?: number) {
  if (!seconds) return '0분';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}시간 ${m}분`;
  return `${m}분`;
}

export default function UserProfileScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const targetId = parseInt(id, 10);
  const { user: me } = useUserStore();

  const [profile, setProfile] = useState<User | null>(null);
  const [stats, setStats] = useState<{ books_count: number; total_seconds: number } | null>(null);
  const [friendStatus, setFriendStatus] = useState<FriendshipStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  const isMe = me?.id === targetId;

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [profileData, statsData] = await Promise.all([
        usersApi.getProfile(targetId),
        usersApi.getStats(targetId),
      ]);
      setProfile(profileData);
      setStats(statsData);
      if (!isMe) {
        const status = await friendsApi.getStatus(targetId);
        setFriendStatus(status);
      }
    } catch {
      Alert.alert('오류', '프로필을 불러오지 못했습니다.');
    } finally {
      setIsLoading(false);
    }
  }, [targetId, isMe]);

  useEffect(() => { if (!isNaN(targetId)) load(); }, [targetId, load]);

  const friendBtnLabel = () => {
    if (!friendStatus || friendStatus.status === 'none') return '친구 추가';
    if (friendStatus.status === 'accepted') return '친구';
    if (friendStatus.status === 'pending' && !friendStatus.is_requester) return '수락하기';
    return '요청 보냄';
  };
  const friendBtnIcon = () => {
    if (!friendStatus || friendStatus.status === 'none') return <UserPlus size={14} color="white" />;
    if (friendStatus.status === 'accepted') return <UserCheck size={14} color="white" />;
    if (friendStatus.status === 'pending' && !friendStatus.is_requester) return <UserCheck size={14} color="white" />;
    return <UserX size={14} color="white" />;
  };

  const removeFriendship = async () => {
    if (!friendStatus?.id) return;
    setActionBusy(true);
    try {
      await friendsApi.remove(friendStatus.id);
      setFriendStatus({ status: 'none' });
    } catch {
      Alert.alert('오류', '요청 처리에 실패했습니다.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleFriendAction = async () => {
    if (actionBusy) return;

    // 이미 친구인 상태에서 또 누르면 "절교"로 이어지는 파괴적 동작이라 확인을 거친다.
    if (friendStatus?.status === 'accepted') {
      Alert.alert('친구 끊기', `${profile?.name ?? '이 사용자'}님과 친구를 끊으시겠습니까?`, [
        { text: '취소', style: 'cancel' },
        { text: '확인', style: 'destructive', onPress: removeFriendship },
      ]);
      return;
    }

    setActionBusy(true);
    try {
      if (!friendStatus || friendStatus.status === 'none') {
        const created = await friendsApi.sendRequest(targetId);
        setFriendStatus({ status: 'pending', is_requester: true, id: created.id });
      } else if (friendStatus.status === 'pending' && !friendStatus.is_requester && friendStatus.id) {
        await friendsApi.accept(friendStatus.id);
        setFriendStatus({ ...friendStatus, status: 'accepted' });
      } else if (friendStatus.id) {
        // 내가 보낸 요청을 취소하는 경우 — 파괴적이지 않으니 확인 없이 바로 처리.
        await friendsApi.remove(friendStatus.id);
        setFriendStatus({ status: 'none' });
      }
    } catch {
      Alert.alert('오류', '요청 처리에 실패했습니다.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>프로필</Text>
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : !profile ? (
        <View style={styles.center}>
          <UserIcon size={40} color={Colors.border} />
          <Text style={styles.emptyText}>사용자를 찾을 수 없습니다.</Text>
        </View>
      ) : (
        <View style={styles.content}>
          <View style={styles.profileCard}>
            {profile.profile_image ? (
              <Image source={{ uri: profile.profile_image }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarPlaceholder]}>
                <Text style={styles.avatarText}>{profile.name[0]}</Text>
              </View>
            )}
            <Text style={styles.name}>{profile.name}</Text>
            {profile.location ? <Text style={styles.meta}>{profile.location}</Text> : null}

            {!isMe && (
              <TouchableOpacity
                style={[styles.friendBtn, friendStatus?.status === 'accepted' && styles.friendBtnAccepted]}
                onPress={handleFriendAction}
                disabled={actionBusy}
              >
                {actionBusy ? <ActivityIndicator size="small" color="white" /> : friendBtnIcon()}
                <Text style={styles.friendBtnText}>{friendBtnLabel()}</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <BookMarked size={16} color={Colors.primary} />
              <Text style={styles.statValue}>{stats?.books_count ?? 0}권</Text>
              <Text style={styles.statLabel}>완독</Text>
            </View>
            <View style={styles.statCard}>
              <Clock size={16} color={Colors.primary} />
              <Text style={styles.statValue}>{formatReadingTime(stats?.total_seconds)}</Text>
              <Text style={styles.statLabel}>독서 시간</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
    paddingTop: Platform.OS === 'ios' ? 16 : Spacing.sm,
    backgroundColor: Colors.background,
  },
  backBtn: { padding: 8 },
  headerTitle: { fontSize: FontSize.md, fontWeight: '800', color: Colors.text },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, padding: Spacing.xl },
  emptyText: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },

  content: { padding: Spacing.md, gap: Spacing.md },
  profileCard: {
    alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.xl,
    padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, ...Shadow.md,
  },
  avatar: { width: 72, height: 72, borderRadius: 36 },
  avatarPlaceholder: { backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: 'white', fontWeight: '900', fontSize: FontSize.xxl },
  name: { fontSize: FontSize.lg, fontWeight: '900', color: Colors.text },
  meta: { fontSize: FontSize.sm, color: Colors.textSecondary, fontWeight: '600' },

  friendBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: Colors.primary, borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg, paddingVertical: 8, marginTop: 4,
  },
  friendBtnAccepted: { backgroundColor: '#22c55e' },
  friendBtnText: { color: 'white', fontWeight: '800', fontSize: FontSize.sm },

  statsRow: { flexDirection: 'row', gap: Spacing.sm },
  statCard: {
    flex: 1, alignItems: 'center', gap: 4,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    padding: Spacing.md, borderWidth: 1, borderColor: Colors.border, ...Shadow.sm,
  },
  statValue: { fontSize: FontSize.md, fontWeight: '900', color: Colors.text },
  statLabel: { fontSize: FontSize.xs, color: Colors.textMuted, fontWeight: '700' },
});
