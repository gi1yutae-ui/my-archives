/* 사이트 설정 — Supabase 프로젝트 주소와 공개용 키(anon / publishable)만 넣는 곳.
   이 두 값은 원래 공개되는 값이라 저장소에 올라가도 괜찮습니다.
   (service_role / secret 키, 비밀번호는 절대 여기에 넣지 마세요.)
   비워 두면 로그인 없이 '이 브라우저에만 저장' 모드로 동작합니다. */
window.SITE_CONFIG = {
  supabaseUrl: '',   // 예: 'https://abcdefghijkl.supabase.co'
  supabaseKey: ''    // 예: 'sb_publishable_...' 또는 'eyJhbGciOi...'(anon)
};
