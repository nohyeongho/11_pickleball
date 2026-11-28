import React, { useState } from 'react';
import { TournamentApplication } from '../../types/tournament';
import { ApplicationCard } from './ApplicationCard';
import { Search, HelpCircle, FileText, Lock } from 'lucide-react';

interface InquirySectionProps {
  applications: TournamentApplication[];
  onRequestCancel: (id: string) => void;
}

export const InquirySection: React.FC<InquirySectionProps> = ({
  applications,
  onRequestCancel,
}) => {
  const [keyword, setKeyword] = useState('');
  const [password, setPassword] = useState('');
  const [inputError, setInputError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [searchResults, setSearchResults] = useState<TournamentApplication[]>([]);

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = keyword.trim().toLowerCase();

    // 타인의 신청 내역이 이름/번호 검색만으로 노출되는 것을 막기 위해 검색어와 비밀번호를 모두 필수로 요구함
    if (!q || !password) {
      setInputError('검색어(접수번호·성함·연락처)와 신청 비밀번호를 모두 입력해 주세요.');
      setHasSearched(false);
      setSearchResults([]);
      return;
    }

    setInputError('');
    setHasSearched(true);

    const matches = applications.filter((a) => {
      const matchesKeyword =
        a.regNumber.toLowerCase().includes(q) ||
        a.player1Name.toLowerCase().includes(q) ||
        a.player2Name.toLowerCase().includes(q) ||
        a.player1Phone.includes(q) ||
        a.player2Phone.includes(q) ||
        a.depositorName.toLowerCase().includes(q) ||
        a.clubName.toLowerCase().includes(q);

      const matchesPassword = (a.confirmPassword || '') === password;
      return matchesKeyword && matchesPassword;
    });

    setSearchResults(matches);
  };

  return (
    <section id="tab-inquiry" className="break-keep">
      <div className="card-clean p-4 sm:p-8 bg-white/95 backdrop-blur-sm border border-slate-200/90 shadow-sm">
        <div className="border-b border-slate-100 pb-5 mb-7">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-gradient-to-br from-purple-50 to-pink-50 text-rose-600 border border-pink-200/70">
              <Search className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h2 className="text-xl font-black bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 bg-clip-text text-transparent tracking-tight">
                참가신청 조회 및 취소
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                접수번호 또는 선수 성함·연락처와 신청 시 입력한 비밀번호를 함께 입력해 조회할 수 있습니다.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSearch} className="space-y-2.5 mb-6">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <input
                type="text"
                id="searchKeyword"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  if (inputError) setInputError('');
                }}
                placeholder="접수번호(예: 2027-A-001) 또는 선수 이름, 휴대폰번호 검색"
                className="input-field !pl-10"
                style={{ paddingLeft: '2.625rem' }}
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <div className="relative sm:w-52">
              <input
                type="password"
                id="searchPassword"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (inputError) setInputError('');
                }}
                placeholder="신청 비밀번호"
                className="input-field !pl-10"
                style={{ paddingLeft: '2.625rem' }}
              />
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <button
              type="submit"
              className="px-7 py-3 btn-primary-athletic font-bold rounded-xl text-sm shadow-sm hover:opacity-95 shrink-0 whitespace-nowrap"
            >
              검색하기
            </button>
          </div>
          {inputError && (
            <p className="text-xs font-semibold text-rose-600 px-1">
              {inputError}
            </p>
          )}
        </form>

        <div id="searchResultContainer" className="space-y-4">
          {!hasSearched ? (
            <div
              className="text-center py-14 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center gap-2 text-slate-500 px-4"
            >
              <HelpCircle className="w-8 h-8 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">검색어(접수번호 또는 선수 성함)와 신청 비밀번호를 입력하세요.</p>
              <p className="text-xs text-slate-400">
                신청 시 등록한 비밀번호가 일치하는 내역만 안전하게 조회됩니다.
              </p>
            </div>
          ) : searchResults.length === 0 ? (
            <div
              className="text-center py-14 rounded-2xl border border-rose-200 bg-rose-50/60 flex flex-col items-center justify-center gap-2 px-4"
            >
              <FileText className="w-8 h-8 text-rose-500" />
              <p className="text-sm font-bold text-rose-800">
                일치하는 참가신청 내역이 없거나 비밀번호가 올바르지 않습니다.
              </p>
              <p className="text-xs text-rose-600/80">
                접수번호·선수 성함과 신청 시 등록한 비밀번호가 정확한지 확인 후 다시 검색해 주세요.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="text-xs font-semibold text-slate-500 px-1">
                검색 결과 <span className="font-bold text-rose-600">{searchResults.length}</span>건
              </div>
              {searchResults.map((app) => (
                <ApplicationCard
                  key={app.id}
                  application={app}
                  onRequestCancel={onRequestCancel}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
