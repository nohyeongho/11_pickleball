import React, { useState, useEffect } from 'react';
import { BookOpen, Save, RotateCcw, Eye } from 'lucide-react';
import { DEFAULT_GUIDE_CONTENT, DEFAULT_GUIDE_TITLE } from '../../constants/defaults';

interface GuideManagerProps {
  initialTitle: string;
  initialContent: string;
  onSave: (title: string, content: string) => void;
  onPreview: () => void;
}

/**
 * 관리자 대시보드 내 '대회 운영안내(공지사항)' 편집 컴포넌트
 * - 저장된 커스텀 공지가 없으면 기본 요강 전문을 편집기에 채워주어 일부 문구만 쉽게 수정할 수 있음
 * - '기본 요강으로 복원' 시 빈 값을 저장하여 원래의 카드형 공식 요강 디자인으로 되돌림
 */
export const GuideManager: React.FC<GuideManagerProps> = ({
  initialTitle,
  initialContent,
  onSave,
  onPreview,
}) => {
  const isCustomized = Boolean(initialContent.trim() || initialTitle.trim());
  const [title, setTitle] = useState(initialTitle || DEFAULT_GUIDE_TITLE);
  const [content, setContent] = useState(initialContent || DEFAULT_GUIDE_CONTENT);

  useEffect(() => {
    setTitle(initialTitle || DEFAULT_GUIDE_TITLE);
    setContent(initialContent || DEFAULT_GUIDE_CONTENT);
  }, [initialTitle, initialContent]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      alert('공지사항 본문 내용을 입력해 주세요.');
      return;
    }
    onSave(title.trim() || DEFAULT_GUIDE_TITLE, content.trim());
  };

  const handleResetToDefault = () => {
    if (!confirm('수정하신 공지사항을 초기화하고 기본 공식 요강으로 되돌리시겠습니까?')) {
      return;
    }
    setTitle(DEFAULT_GUIDE_TITLE);
    setContent(DEFAULT_GUIDE_CONTENT);
    onSave('', '');
  };

  return (
    <div id="guide-editor-section" className="rounded-2xl p-5 mb-6 shadow-2xs border border-zinc-200 bg-white">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-rose-500 shrink-0" />
          <h3 className="text-sm font-bold text-zinc-900">대회 운영안내 (공지사항) 편집</h3>
        </div>
        <span
          className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold border self-start sm:self-auto ${
            isCustomized
              ? 'bg-pink-50 text-rose-700 border-pink-200'
              : 'bg-slate-50 text-slate-600 border-slate-200'
          }`}
        >
          {isCustomized ? '사용자 수정본 적용 중' : '기본 공식 요강 사용 중'}
        </span>
      </div>

      <p className="text-xs mb-4 text-zinc-500 leading-relaxed break-keep">
        안내 팝업의 제목과 본문을 수정하고 저장하면 모든 참가자 화면에 즉시 반영됩니다.{' '}
        <span className="text-zinc-400">
          (`1. 제목` 형태의 줄은 소제목으로, `◈` 기호나 URL은 자동으로 강조 표시됩니다.)
        </span>
      </p>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="guideTitleInput" className="block text-xs font-bold text-zinc-700 mb-1">
            공지사항 상단 제목
          </label>
          <input
            id="guideTitleInput"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={DEFAULT_GUIDE_TITLE}
            className="input-field text-sm bg-white border border-zinc-300"
          />
        </div>

        <div>
          <label htmlFor="guideContentInput" className="block text-xs font-bold text-zinc-700 mb-1">
            공지사항 본문 내용
          </label>
          <textarea
            id="guideContentInput"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={12}
            className="input-field text-xs sm:text-sm bg-white border border-zinc-300 leading-relaxed font-normal resize-y min-h-[220px]"
            placeholder="대회 운영안내 내용을 입력하세요..."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onPreview}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 flex items-center gap-1.5 transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-zinc-500" />
              <span>팝업 미리보기</span>
            </button>

            <button
              type="button"
              onClick={handleResetToDefault}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-zinc-500" />
              <span>기본 요강으로 복원</span>
            </button>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 btn-primary-athletic rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-2xs"
          >
            <Save className="w-4 h-4" />
            <span>공지사항 저장하기</span>
          </button>
        </div>
      </form>
    </div>
  );
};
