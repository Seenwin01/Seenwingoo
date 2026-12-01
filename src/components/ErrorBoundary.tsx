import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d11] p-6">
          <div className="w-full max-w-md rounded-2xl bg-[#141821] border border-[#ef4444]/40 p-6 text-center shadow-2xl">
            <div className="w-12 h-12 mx-auto rounded-xl bg-[#2a1619] border border-[#ef4444]/40 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6 text-[#f87171]" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#f6f1e6]">
              ระบบพบข้อผิดพลาดชั่วคราว
            </h2>
            <p className="text-xs text-[#b5aea0] mt-2 leading-relaxed break-words">
              เกิดข้อผิดพลาดระหว่างแสดงผล กรุณากดปุ่มด้านล่างเพื่อกลับเข้าสู่เกม
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] text-sm font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>กลับเข้าสู่แพลตฟอร์ม</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
