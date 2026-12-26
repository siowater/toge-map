# 峠マップ

[峠マップを開く](https://siowater.github.io/toge-map/)

GPX・KMLのルートを地図と標高グラフで確認し、選んだ区間の距離と勾配を測れるスマートフォン向けツールです。

「GPX / KML」でファイルを開き、標高グラフをドラッグして区間を選びます。「マイルート」で保存したファイルは端末のブラウザ内に残ります。サイトデータを消すと失われるため、元のファイルは保管してください。

地図や標高の取得時には国土地理院に対象地域のタイルをリクエストします。標高の補完値は地表の推定値です。初期サンプルは標高が架空です。操作は停車中にお願いします。

- 地図・標高は[地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)を使用し、欠損標高はDEM10Bを加工して補完します。
- サンプル経路は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)（ODbL） / OSRM。
- 地図表示には[OpenLayers](docs/vendor/LICENSE.md)を使用しています。
