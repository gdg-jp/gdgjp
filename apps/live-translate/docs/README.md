# live-translate ドキュメント

本ディレクトリは `apps/live-translate`（`translate.gdgs.jp`）における設計・仕様・運用ルールの真実の源泉（Single Source of Truth）です。

## 言語ポリシー

- 本ディレクトリ配下のドキュメントは**日本語**で記述します（API フィールド名、型名、コマンド、コードスニペット等の技術識別子を除く）。

## 目次

- アーキテクチャ
  - [システム概要・技術スタック](architecture/overview.md)
  - [システムフロー・認証シーケンス](architecture/system-flow.md)
- API・データベース
  - [API エンドポイント仕様](api/endpoints.md)
  - [D1 データベーススキーマ](database/schema.md)
- 運用・記録
  - [運用ルール・開発フロー](rules/operations.md)
  - [変更履歴・ADR](records/CHANGELOG.md)
