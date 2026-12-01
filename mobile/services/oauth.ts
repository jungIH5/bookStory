import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { usersApi, User } from './api';

WebBrowser.maybeCompleteAuthSession();

export type OAuthProvider = 'kakao' | 'naver' | 'google';

const CLIENT_IDS: Record<OAuthProvider, string | undefined> = {
  kakao: process.env.EXPO_PUBLIC_KAKAO_CLIENT_ID,
  naver: process.env.EXPO_PUBLIC_NAVER_CLIENT_ID,
  google: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID,
};

function buildAuthUrl(provider: OAuthProvider, clientId: string, redirectUri: string): string {
  const redirect = encodeURIComponent(redirectUri);
  switch (provider) {
    case 'kakao':
      return `https://kauth.kakao.com/oauth/authorize?client_id=${clientId}&redirect_uri=${redirect}&response_type=code`;
    case 'naver':
      return `https://nid.naver.com/oauth2.0/authorize?response_type=code&client_id=${clientId}&redirect_uri=${redirect}&state=bookstory`;
    case 'google':
      return `https://accounts.google.com/o/oauth2/auth?client_id=${clientId}&redirect_uri=${redirect}&response_type=code&scope=email%20profile`;
  }
}

export async function startOAuthLogin(provider: OAuthProvider): Promise<User> {
  const clientId = CLIENT_IDS[provider];
  if (!clientId) {
    throw new Error(`${provider} 로그인은 아직 준비 중입니다.`);
  }

  const redirectUri = Linking.createURL('oauth-callback');
  const authUrl = buildAuthUrl(provider, clientId, redirectUri);

  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
  if (result.type !== 'success' || !result.url) {
    throw new Error('로그인이 취소되었습니다.');
  }

  const { queryParams } = Linking.parse(result.url);
  const code = queryParams?.code as string | undefined;
  if (!code) {
    throw new Error('인증 코드를 받지 못했습니다.');
  }

  return usersApi.oauthCallback(provider, code, redirectUri);
}
