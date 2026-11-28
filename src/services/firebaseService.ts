import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import {
  DEFAULT_ACCOUNT,
  DEFAULT_CAPACITIES,
  DEFAULT_DIVISION_CODES,
  DEFAULT_DIVISIONS,
  DEFAULT_OPEN_AT,
  MAX_WAITLIST,
} from '../constants/defaults';
import {
  DivisionCapacities,
  DivisionCodes,
  TournamentApplication,
} from '../types/tournament';
import { getNextDivisionCode, sortDivisions } from '../utils/formatters';
import {
  ApplicationCreatePayload,
  TournamentDataResponse,
} from './apiService';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface TournamentSettingsDoc {
  depositAccount: string;
  divisions: string[];
  capacities: DivisionCapacities;
  divisionCodes: DivisionCodes;
  openAt?: string;
  guideTitle?: string;
  guideContent?: string;
  updatedAt: string;
}

const SETTINGS_DOC_PATH = 'settings/tournament';
const APPLICATIONS_COLL_PATH = 'applications';

// 사용자 기기 시계 조작을 막기 위해 서버 응답 헤더의 표준시와 로컬 시계 간의 오차(ms)를 캐싱함
let serverTimeOffsetMs = 0;

/**
 * 현재 호스팅 서버의 HTTP Date 헤더를 조회해 기기 시계와의 오차(ms)를 동기화함
 * - 네트워크 오류나 헤더 누락 시 기존 오차(기본 0)를 유지해 서비스 중단을 방지함
 */
export async function syncServerTimeOffset(): Promise<number> {
  if (typeof window === 'undefined') return 0;
  try {
    const res = await fetch(`${window.location.origin}/?t=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
    });
    const dateHeader = res.headers.get('date');
    if (dateHeader) {
      const serverMs = new Date(dateHeader).getTime();
      if (!isNaN(serverMs)) {
        serverTimeOffsetMs = serverMs - Date.now();
      }
    }
  } catch {
    // 오프라인 등 조회 실패 시 기존 오프셋 유지
  }
  return serverTimeOffsetMs;
}

/** 서버 표준시와 동기화된 현재 시각(ms) 반환 */
export function getTrustedNow(): number {
  return Date.now() + serverTimeOffsetMs;
}

export const firebaseService = {
  /**
   * Initializes default tournament settings in Firestore if not already present
   */
  async ensureSettingsInitialized(): Promise<TournamentSettingsDoc> {
    try {
      const settingsRef = doc(db, 'settings', 'tournament');
      const snap = await getDoc(settingsRef);
      if (snap.exists()) {
        const data = snap.data() as Partial<TournamentSettingsDoc>;
        return {
          depositAccount: data.depositAccount || DEFAULT_ACCOUNT,
          divisions: sortDivisions(data.divisions && data.divisions.length > 0 ? data.divisions : DEFAULT_DIVISIONS),
          capacities: data.capacities || DEFAULT_CAPACITIES,
          divisionCodes: data.divisionCodes || DEFAULT_DIVISION_CODES,
          openAt: data.openAt || DEFAULT_OPEN_AT,
          guideTitle: data.guideTitle || '',
          guideContent: data.guideContent || '',
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
      } else {
        const initialSettings: TournamentSettingsDoc = {
          depositAccount: DEFAULT_ACCOUNT,
          divisions: DEFAULT_DIVISIONS,
          capacities: DEFAULT_CAPACITIES,
          divisionCodes: DEFAULT_DIVISION_CODES,
          openAt: DEFAULT_OPEN_AT,
          guideTitle: '',
          guideContent: '',
          updatedAt: new Date().toISOString(),
        };
        await setDoc(settingsRef, initialSettings);
        return initialSettings;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, SETTINGS_DOC_PATH);
      throw err;
    }
  },

  subscribeToTournament(
    onData: (data: TournamentDataResponse) => void,
    onError: (err: unknown) => void
  ): () => void {
    let currentApplications: TournamentApplication[] = [];
    let currentSettings: TournamentSettingsDoc = {
      depositAccount: DEFAULT_ACCOUNT,
      divisions: DEFAULT_DIVISIONS,
      capacities: DEFAULT_CAPACITIES,
      divisionCodes: DEFAULT_DIVISION_CODES,
      openAt: DEFAULT_OPEN_AT,
      guideTitle: '',
      guideContent: '',
      updatedAt: new Date().toISOString(),
    };

    const emit = () => {
      onData({
        result: 'success',
        applications: currentApplications,
        divisions: currentSettings.divisions,
        capacities: currentSettings.capacities,
        divisionCodes: currentSettings.divisionCodes,
        depositAccount: currentSettings.depositAccount,
        openAt: currentSettings.openAt,
        guideTitle: currentSettings.guideTitle || '',
        guideContent: currentSettings.guideContent || '',
        serverTime: new Date().toISOString(),
        updatedAt: currentSettings.updatedAt,
      });
    };

    // 1. Applications collection listener
    const unsubApps = onSnapshot(
      collection(db, APPLICATIONS_COLL_PATH),
      (snapshot) => {
        const list: TournamentApplication[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as TournamentApplication;
          list.push({
            ...data,
            id: docSnap.id,
          });
        });

        // Sort applications by registration number or createdAt
        list.sort((a, b) => {
          if (a.division !== b.division) {
            return a.division.localeCompare(b.division, 'ko');
          }
          return a.regNumber.localeCompare(b.regNumber);
        });

        currentApplications = list;
        emit();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, APPLICATIONS_COLL_PATH);
        onError(error);
      }
    );

    // 2. Settings document listener
    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'tournament'),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data() as Partial<TournamentSettingsDoc>;
          currentSettings = {
            depositAccount: data.depositAccount || DEFAULT_ACCOUNT,
            divisions: sortDivisions(data.divisions && data.divisions.length > 0 ? data.divisions : DEFAULT_DIVISIONS),
            capacities: data.capacities || DEFAULT_CAPACITIES,
            divisionCodes: data.divisionCodes || DEFAULT_DIVISION_CODES,
            openAt: data.openAt || DEFAULT_OPEN_AT,
            guideTitle: data.guideTitle || '',
            guideContent: data.guideContent || '',
            updatedAt: data.updatedAt || new Date().toISOString(),
          };
        } else {
          firebaseService.ensureSettingsInitialized().catch(console.error);
        }
        emit();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, SETTINGS_DOC_PATH);
        onError(error);
      }
    );

    return () => {
      unsubApps();
      unsubSettings();
    };
  },

  async getTournamentData(): Promise<TournamentDataResponse> {
    try {
      const settings = await this.ensureSettingsInitialized();
      const appsSnap = await getDocs(collection(db, APPLICATIONS_COLL_PATH));
      const applications: TournamentApplication[] = [];
      appsSnap.forEach((docSnap) => {
        applications.push({
          ...(docSnap.data() as TournamentApplication),
          id: docSnap.id,
        });
      });

      applications.sort((a, b) => {
        if (a.division !== b.division) {
          return a.division.localeCompare(b.division, 'ko');
        }
        return a.regNumber.localeCompare(b.regNumber);
      });

      return {
        result: 'success',
        applications,
        divisions: settings.divisions,
        capacities: settings.capacities,
        divisionCodes: settings.divisionCodes,
        depositAccount: settings.depositAccount,
        openAt: settings.openAt,
        guideTitle: settings.guideTitle || '',
        guideContent: settings.guideContent || '',
        serverTime: new Date().toISOString(),
        updatedAt: settings.updatedAt,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, APPLICATIONS_COLL_PATH);
      throw err;
    }
  },

  /**
   * Register a new participant application in Firestore
   */
  async createApplication(payload: ApplicationCreatePayload): Promise<{
    result: 'success';
    application: TournamentApplication;
    applications: TournamentApplication[];
    depositAccount: string;
  }> {
    const {
      eventType,
      division,
      clubName,
      player1Name,
      player1Phone,
      player2Name,
      player2Phone,
      depositorName,
      confirmPassword,
    } = payload;

    if (!eventType || !division || !player1Name || !player2Name || !player1Phone || !player2Phone) {
      throw new Error('모든 필수 정보를 입력해주세요.');
    }

    const currentData = await this.getTournamentData();
    const { applications, capacities, divisionCodes, depositAccount, openAt } = currentData;

    if (openAt) {
      await syncServerTimeOffset();
      const openTime = new Date(openAt).getTime();
      if (!isNaN(openTime) && getTrustedNow() < openTime) {
        const openTimeStr = new Date(openAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
        throw new Error(`대회 참가신청 접수 오픈 전입니다. (오픈 일시: ${openTimeStr})`);
      }
    }

    const p1NameTrim = player1Name.trim();
    const p2NameTrim = player2Name.trim();
    const p1PhoneClean = player1Phone.replace(/[^0-9]/g, '');
    const p2PhoneClean = player2Phone.replace(/[^0-9]/g, '');

    // 동일 선수가 기존 신청의 선수1/선수2 자리를 바꿔 입력하더라도 정확히 식별하기 위해 교차 비교 헬퍼 사용
    const isSamePlayer = (nameA: string, phoneA: string, nameB: string, phoneB: string) =>
      nameA.trim() === nameB && phoneA.replace(/[^0-9]/g, '') === phoneB;

    // 대회 요강(복수 종목 출전 시 동일 레벨만 허용)에 따라 종목·부수별 중복 검증 수행
    for (const app of applications) {
      if (app.status === '취소됨') continue;

      const hasMatchedPlayer =
        isSamePlayer(app.player1Name, app.player1Phone, p1NameTrim, p1PhoneClean) ||
        isSamePlayer(app.player2Name, app.player2Phone, p1NameTrim, p1PhoneClean) ||
        isSamePlayer(app.player1Name, app.player1Phone, p2NameTrim, p2PhoneClean) ||
        isSamePlayer(app.player2Name, app.player2Phone, p2NameTrim, p2PhoneClean);

      if (!hasMatchedPlayer) continue;

      const existingEventType = app.eventType || '혼합복식';

      // 1) 같은 종목 중복 신청 차단 (예: 혼복 신청 후 혼복 재신청 불가)
      if (existingEventType === eventType) {
        throw new Error(
          `이미 [${eventType}] 종목에 등록된 선수 정보(성함 및 연락처)가 있습니다. (기존 신청: ${app.division} ${existingEventType})`
        );
      }

      // 2) 다른 종목 추가 신청 시 기존 신청 부수와 다르면 차단 (예: 4부 혼복 후 3부 여복 불가)
      if (app.division !== division) {
        throw new Error(
          `두 종목 이상 출전 시 동일한 부수(${app.division})로만 신청 가능합니다. (기존 신청: ${app.division} ${existingEventType})`
        );
      }
    }

    // 부수 + 종목(남복/여복/혼복) 조합별로 정원과 대기자를 별도로 계산해야 다른 종목이 합산 마감되지 않음
    const capacity = capacities[division] || 16;
    const divApps = applications.filter(
      (a) =>
        a.division === division &&
        (a.eventType || '혼합복식') === eventType &&
        a.status !== '취소됨'
    );
    const normalApps = divApps.filter((a) => a.status.startsWith('정상'));
    const waitApps = divApps.filter((a) => a.status.includes('대기자'));

    let status = '정상 (입금대기)';
    if (normalApps.length >= capacity) {
      if (waitApps.length >= MAX_WAITLIST) {
        throw new Error(
          `해당 종목(${division} ${eventType})은 정원(${capacity}팀) 및 대기(${MAX_WAITLIST}팀)가 모두 마감되었습니다.`
        );
      }
      status = `대기자 (${waitApps.length + 1}순번)`;
    }

    // 동시 신청 시에도 문서 ID가 겹쳐 기존 데이터를 덮어쓰지 않도록 난수 접미사를 포함함
    const newId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let divCode = divisionCodes[division];
    if (!divCode) {
      divCode = getNextDivisionCode(divisionCodes);
      divisionCodes[division] = divCode;
      await updateDoc(doc(db, 'settings', 'tournament'), {
        divisionCodes,
        updatedAt: new Date().toISOString(),
      });
    }

    // 기존 접수번호 중 가장 큰 순번 다음 번호를 채번하여 취소 건이나 동시성으로 인한 번호 중복을 방지함
    const allDivApps = applications.filter((a) => a.division === division);
    const maxSeq = allDivApps.reduce((max, a) => {
      const parts = a.regNumber?.split('-');
      const seq = parts && parts.length > 0 ? parseInt(parts[parts.length - 1], 10) : 0;
      return !isNaN(seq) && seq > max ? seq : max;
    }, 0);
    const seqNum = Math.max(allDivApps.length, maxSeq) + 1;
    const regNumber = `2027-${divCode}-${String(seqNum).padStart(3, '0')}`;
    const createdAt = new Date(getTrustedNow()).toLocaleString('ko-KR', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: true,
    });

    const newApp: TournamentApplication = {
      id: newId,
      regNumber,
      division,
      clubName: clubName || '개인',
      player1Name,
      player1Phone,
      player2Name,
      player2Phone,
      depositorName: depositorName || player1Name,
      confirmPassword: confirmPassword || '0000',
      eventType,
      status,
      createdAt,
    };

    try {
      await setDoc(doc(db, APPLICATIONS_COLL_PATH, newId), newApp);
      const updatedApplications = [...applications, newApp];

      return {
        result: 'success',
        application: newApp,
        applications: updatedApplications,
        depositAccount,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${APPLICATIONS_COLL_PATH}/${newId}`);
      throw err;
    }
  },

  /**
   * Cancel an application and auto-promote waitlist
   */
  async cancelApplication(
    id: string,
    password?: string,
    isAdmin = false
  ): Promise<{
    result: 'success';
    message: string;
    applications: TournamentApplication[];
  }> {
    const currentData = await this.getTournamentData();
    const appIndex = currentData.applications.findIndex((a) => a.id === id);

    if (appIndex === -1) {
      throw new Error('해당 신청 내역을 찾을 수 없습니다.');
    }

    const app = currentData.applications[appIndex];

    if (!isAdmin) {
      if (!password || app.confirmPassword !== password) {
        throw new Error('비밀번호가 일치하지 않습니다.');
      }
    }

    if (app.status === '취소됨') {
      throw new Error('이미 취소된 신청입니다.');
    }

    const wasNormal = app.status.startsWith('정상');
    const wasWaitlist = app.status.includes('대기자');
    const division = app.division;
    const targetEventType = app.eventType || '혼합복식';

    // 대기자 순번('대기자 (1순번)')을 기준으로 정렬해야 실제 대기 순서대로 승격됨
    const getWaitOrder = (statusStr: string) => {
      const m = statusStr.match(/(\d+)\s*순번/);
      return m ? parseInt(m[1], 10) : 999;
    };

    // Use Batch write to guarantee atomic waitlist promotion
    const batch = writeBatch(db);
    batch.update(doc(db, APPLICATIONS_COLL_PATH, id), { status: '취소됨' });
    app.status = '취소됨';

    let message = '신청이 정상적으로 취소되었습니다.';

    // 동일 부수 + 동일 종목의 대기자만 필터링하여 타 종목 대기자가 잘못 승격되는 것을 방지함
    const waitlist = currentData.applications
      .filter(
        (a) =>
          a.id !== id &&
          a.division === division &&
          (a.eventType || '혼합복식') === targetEventType &&
          a.status.includes('대기자')
      )
      .sort((a, b) => {
        const orderDiff = getWaitOrder(a.status) - getWaitOrder(b.status);
        return orderDiff !== 0 ? orderDiff : a.regNumber.localeCompare(b.regNumber);
      });

    // 1) 정상 접수 팀 취소 시: 취소 후 남은 정상 팀 수가 정원 미만일 때만 대기 1순번을 승격함
    // (정원이 줄어들었거나 동시성으로 정원을 초과했던 상태에서 승격이 중복 발생하는 것을 방지)
    const capacity = currentData.capacities[division] || 16;
    const remainingNormalCount = currentData.applications.filter(
      (a) =>
        a.id !== id &&
        a.division === division &&
        (a.eventType || '혼합복식') === targetEventType &&
        a.status.startsWith('정상')
    ).length;

    if (wasNormal && remainingNormalCount < capacity && waitlist.length > 0) {
      const firstWait = waitlist[0];
      firstWait.status = '정상 (입금대기)';
      batch.update(doc(db, APPLICATIONS_COLL_PATH, firstWait.id), {
        status: '정상 (입금대기)',
      });
      message += ` 대기 1순번 [${firstWait.player1Name}/${firstWait.player2Name}] 팀이 정상 접수로 자동 승급되었습니다.`;

      for (let i = 1; i < waitlist.length; i++) {
        const newStatus = `대기자 (${i}순번)`;
        waitlist[i].status = newStatus;
        batch.update(doc(db, APPLICATIONS_COLL_PATH, waitlist[i].id), {
          status: newStatus,
        });
      }
    } else if (wasWaitlist && waitlist.length > 0) {
      // 2) 대기자 본인이 취소 시: 남은 대기 팀들의 순번을 빈틈없이 다시 부여함
      for (let i = 0; i < waitlist.length; i++) {
        const newStatus = `대기자 (${i + 1}순번)`;
        if (waitlist[i].status !== newStatus) {
          waitlist[i].status = newStatus;
          batch.update(doc(db, APPLICATIONS_COLL_PATH, waitlist[i].id), {
            status: newStatus,
          });
        }
      }
    }

    try {
      await batch.commit();
      return {
        result: 'success',
        message,
        applications: currentData.applications,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${APPLICATIONS_COLL_PATH}/${id}`);
      throw err;
    }
  },

  /**
   * Toggle deposit confirmation status
   */
  async toggleDepositStatus(id: string): Promise<{
    result: 'success';
    application: TournamentApplication;
    applications: TournamentApplication[];
    message: string;
  }> {
    const currentData = await this.getTournamentData();
    const app = currentData.applications.find((a) => a.id === id);

    if (!app) {
      throw new Error('신청 내역을 찾을 수 없습니다.');
    }

    let nextStatus = app.status;
    let message = '';

    if (app.status === '정상 (입금대기)') {
      nextStatus = '정상 (입금확인완료)';
      message = '입금 확인 처리가 완료되었습니다.';
    } else if (app.status === '정상 (입금확인완료)') {
      nextStatus = '정상 (입금대기)';
      message = '입금 상태가 [입금대기]로 변경되었습니다.';
    } else {
      throw new Error('정상 접수 상태의 신청만 입금 처리를 변경할 수 있습니다.');
    }

    try {
      await updateDoc(doc(db, APPLICATIONS_COLL_PATH, id), { status: nextStatus });
      app.status = nextStatus;

      return {
        result: 'success',
        application: app,
        applications: currentData.applications,
        message,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${APPLICATIONS_COLL_PATH}/${id}`);
      throw err;
    }
  },

  /**
   * Update divisions, capacities, and division codes
   */
  async updateDivisions(payload: {
    divisions: string[];
    capacities: DivisionCapacities;
    divisionCodes: DivisionCodes;
  }): Promise<{
    result: 'success';
    divisions: string[];
    capacities: DivisionCapacities;
    divisionCodes: DivisionCodes;
  }> {
    try {
      const sorted = sortDivisions(payload.divisions);
      await updateDoc(doc(db, 'settings', 'tournament'), {
        divisions: sorted,
        capacities: payload.capacities,
        divisionCodes: payload.divisionCodes,
        updatedAt: new Date().toISOString(),
      });

      return {
        result: 'success',
        divisions: sorted,
        capacities: payload.capacities,
        divisionCodes: payload.divisionCodes,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, SETTINGS_DOC_PATH);
      throw err;
    }
  },

  /**
   * Update capacity of a division
   */
  async updateCapacity(
    division: string,
    capacity: number
  ): Promise<{
    result: 'success';
    capacities: DivisionCapacities;
  }> {
    const currentData = await this.getTournamentData();
    const newCapacities = { ...currentData.capacities, [division]: capacity };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'settings', 'tournament'), {
        capacities: newCapacities,
        updatedAt: new Date().toISOString(),
      });

      // 정원을 늘렸을 때 각 종목(남복/여복/혼복)별로 빈 정원만큼 기존 대기자를 자동 승격시킴
      const getWaitOrder = (statusStr: string) => {
        const m = statusStr.match(/(\d+)\s*순번/);
        return m ? parseInt(m[1], 10) : 999;
      };

      const eventTypes = ['남자복식', '여자복식', '혼합복식'] as const;
      for (const evt of eventTypes) {
        const activeApps = currentData.applications.filter(
          (a) =>
            a.division === division &&
            (a.eventType || '혼합복식') === evt &&
            a.status !== '취소됨'
        );
        const normalCount = activeApps.filter((a) => a.status.startsWith('정상')).length;
        let availableSlots = capacity - normalCount;

        if (availableSlots > 0) {
          const waitList = activeApps
            .filter((a) => a.status.includes('대기자'))
            .sort((a, b) => {
              const orderDiff = getWaitOrder(a.status) - getWaitOrder(b.status);
              return orderDiff !== 0 ? orderDiff : a.regNumber.localeCompare(b.regNumber);
            });

          while (availableSlots > 0 && waitList.length > 0) {
            const promoted = waitList.shift();
            if (promoted) {
              batch.update(doc(db, APPLICATIONS_COLL_PATH, promoted.id), {
                status: '정상 (입금대기)',
              });
              availableSlots--;
            }
          }

          waitList.forEach((w, idx) => {
            const nextStatus = `대기자 (${idx + 1}순번)`;
            if (w.status !== nextStatus) {
              batch.update(doc(db, APPLICATIONS_COLL_PATH, w.id), {
                status: nextStatus,
              });
            }
          });
        }
      }

      await batch.commit();

      return {
        result: 'success',
        capacities: newCapacities,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, SETTINGS_DOC_PATH);
      throw err;
    }
  },

  /**
   * Update deposit account information
   */
  async updateDepositAccount(depositAccount: string): Promise<{
    result: 'success';
    depositAccount: string;
  }> {
    try {
      await updateDoc(doc(db, 'settings', 'tournament'), {
        depositAccount,
        updatedAt: new Date().toISOString(),
      });

      return {
        result: 'success',
        depositAccount,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, SETTINGS_DOC_PATH);
      throw err;
    }
  },

  async updateOpenTime(openAt: string): Promise<{
    result: 'success';
    openAt: string;
  }> {
    try {
      await updateDoc(doc(db, 'settings', 'tournament'), {
        openAt,
        updatedAt: new Date().toISOString(),
      });

      return {
        result: 'success',
        openAt,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, SETTINGS_DOC_PATH);
      throw err;
    }
  },

  /**
   * 대회 운영안내(공지사항) 제목 및 본문을 Firestore settings/tournament 문서에 저장함
   */
  async updateGuideContent(
    guideTitle: string,
    guideContent: string
  ): Promise<{
    result: 'success';
    guideTitle: string;
    guideContent: string;
  }> {
    try {
      await setDoc(
        doc(db, 'settings', 'tournament'),
        {
          guideTitle,
          guideContent,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      return {
        result: 'success',
        guideTitle,
        guideContent,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, SETTINGS_DOC_PATH);
      throw err;
    }
  },

  async resetData(confirmText: string): Promise<{
    result: 'success';
    message: string;
  }> {
    if (confirmText !== '초기화') {
      throw new Error("확인 문구('초기화')가 올바르지 않습니다.");
    }

    try {
      const appsSnap = await getDocs(collection(db, APPLICATIONS_COLL_PATH));
      const batch = writeBatch(db);
      appsSnap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });

      const defaultSettings: TournamentSettingsDoc = {
        depositAccount: DEFAULT_ACCOUNT,
        divisions: DEFAULT_DIVISIONS,
        capacities: { ...DEFAULT_CAPACITIES },
        divisionCodes: { ...DEFAULT_DIVISION_CODES },
        openAt: DEFAULT_OPEN_AT,
        updatedAt: new Date().toISOString(),
      };
      batch.set(doc(db, 'settings', 'tournament'), defaultSettings);

      await batch.commit();

      return {
        result: 'success',
        message: 'Firebase 클라우드 데이터가 기본 상태로 깨끗하게 초기화되었습니다.',
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, APPLICATIONS_COLL_PATH);
      throw err;
    }
  },
};
