// DB接続の確認 将来的には外だし
const mysql = require("mysql2"); 
// MySQL接続 本来はuser,passwordなどはコードに記載しない
const connection = mysql.createConnection({
  host: 'mysql',
  user: 'root', // ユーザがrootだとなんでもできるのでよくない
  password: 'mysqlpass', // パスワード記載は特にやばい
  database: 'store',
  timezone:"Z"
});
// 接続確認(起動時にメッセージ出す)
connection.connect((error) => {
  if (error) console.error("DB(MySQL)接続 *** エラー ***:", error);
  else console.log("DB(MySQL) 接続確認 === 成功 ===");
});




// app.js (CommonJS / Node.js 22 対応)
const express = require("express");

// appを定義
const app = express();

// body parser
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// cssやjsファイルは、publicの中身を返す 
app.use(express.static("public"));



// VSCodeローカルテスト時(/proxy/3000/が付与)対応のため追記
require('dotenv').config();
const BASE_PATH = process.env.BASE_PATH || '';
app.use((req, res, next)=>{
  res.locals.basePath = BASE_PATH;
  next();
});

// 口コミ投稿フォームを表示するルート
// 例: /products/20/review のようなURLでアクセス
app.get("/products/:id/review", (req, res) => {
  const productId = req.params.id; // URLから商品IDを取得
  // ここで、商品IDを使ってデータベースから商品の詳細情報を取得する処理があると良いでしょう
  // 例えば、商品の名前（product.name）を表示するために必要です
  connection.query(
    "SELECT * FROM products WHERE id = ?",
    [productId],
    (error, products) => {
      if (error) {
        console.error(error);
        res.status(500).send("エラーが発生しました。");
        return;
      }
      if (products.length === 0) {
        res.status(404).send("商品が見つかりませんでした。");
        return;
      }
      const product = products[0]; // 取得した商品をビューに渡す
      res.render('review_form', { product: product }); // review_form.ejs を表示
    }
  );
});

/*
 * トップ：商品一覧
 */
app.get("/", (req, res) => {

  let errorMessage = "";
let sort=req.query.sort || "id desc";
let sql;

//console.log(sort)
if (sort === "total_quantity desc"){
sql=`SELECT
    p.id, p.name, p.price, p.image_url, p.description, p.favorite, p.stock, p.colors, p.star_rate, p.category,
    SUM(o.quantity) AS total_quantity
FROM
    orders AS o
JOIN
    products AS p ON o.product_id = p.id
GROUP BY
    o.product_id
ORDER BY
    total_quantity DESC;`;
console.log(sql)
}else{
sql=`SELECT * FROM products ORDER BY ${sort}`;
}
console.log(sql)
  connection.query(
    sql,
    (error, results) => {
      if (error) errorMessage = error.message;
      res.render("index.ejs", { products: results || [], errorMessage });
    }
  );
});

/*
 * 発注完了 /:id より先に置かないと、:idに吸い込まれる
 */
app.get("/thanks", (req, res) => {
  res.render("thanks.ejs");
});
/*
 * 管理画面 /:id より先に置かないと、:idに吸い込まれる
 */
app.get("/admin", (req, res)=>{
  res.redirect("/admin/products");
});



/*
 * 注文
 */
app.post("/order", (req, res) => {
  const product_id = req.body.product_id;
  const quantity = 1;

  connection.query(
    // 商品の在庫数を減らす
    "UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?", 
    [quantity, product_id, quantity], 
    (error, result) => {
      if(error){
        // DBでの接続などのエラー
        console.log("UPDATE error:", error);
        return res.render("error.ejs", {
          errorMessage: error.message,
          link_url: `/${product_id}`,
          page_name: "商品ページ",
        });
      }
      // 以下、DBアクセスでエラーが起きなければ
      // 該当の結果がない(在庫なし)、もしくは、affectedRowsが1でない場合
      //　affectedRows は「条件に一致して実際に処理された行数（例：書き込み試行が行われた行）」
      if(!result || result.affectedRows !==1){
        return res.render("error.ejs",{
          errorMessage: "在庫が不足しているか、商品が見つかりません",
          link_url: `/${product_id}`,
          page_name: "商品ページ",
        });
      }

      // 注文データ作成
      connection.query(
        "INSERT INTO orders (product_id, quantity) VALUES (?, ?)", 
        [product_id, quantity], 
        (error) => {
          if (error) { 
            console.error("INSERT order error:", error);
            return res.render("error.ejs", { 
              errorMessage: error.message, 
              link_url: `/${product_id}`, 
              page_name: "商品ページ", 
            });
          }
          // 成功したらサンクスへ
          console.log('購入成功');
          res.redirect("thanks");
        }
      );
    }
  )

  /** トランザクション処理
  // 1) トランザクション開始
  connection.beginTransaction((error) => {
    if (error) { return res.render("error.ejs", { errorMessage: error.message, link_url: `${product_id}`, page_name: "商品ページ", }); }
    // 2) 在庫確認（FOR UPDATEでロック）
    connection.query( "SELECT id, stock FROM products WHERE id = ? FOR UPDATE",[product_id], (error, results) => { 
      if (error) { return connection.rollback(() => { res.render("error.ejs", { errorMessage: error.message, link_url: `/${product_id}`, page_name: "商品ページ", });}); }
      if (!results || results.length === 0) { return connection.rollback(() => { res.render("error.ejs", { errorMessage: "商品が見つかりませんでした", link_url: `/${product_id}`, page_name: "商品ページ", }); }); }
      if (results[0].stock < quantity) { return connection.rollback(() => { res.render("error.ejs", { errorMessage: "在庫が不足しています", link_url: `/${product_id}`, page_name: "商品ページ", }); }); }
      // 3) 在庫減算
      connection.query( 
        "UPDATE products SET stock = stock - ? WHERE id = ?", [quantity, product_id], (error, updateResult) => { 
          if (error || !updateResult || updateResult.affectedRows !== 1) { return connection.rollback(() => { res.render("error.ejs", { errorMessage: error ? error.message : "在庫更新に失敗しました", link_url: `/${product_id}`, page_name: "商品ページ", }); }); }
          // 4) 注文作成
          connection.query(
            "INSERT INTO orders (product_id, quantity, order_date) VALUES (?, ?, NOW())", [product_id, quantity], (error) => {
              if (error) {return connection.rollback(() => { res.render("error.ejs", { errorMessage: error.message, link_url: `/${product_id}`, page_name: "商品ページ", }); });}
              // 5) コミット
              connection.commit((error) => {
                if (error) { return connection.rollback(() => { res.render("error.ejs", { errorMessage: error.message, link_url: `/${product_id}`, page_name: "商品ページ", }); }); }
                // 成功したらサンクスへ
                console.log('購入成功！');
                res.redirect("/thanks");
              });
            }
          );
        }
      );
    });
  });
  **/

});




/*
 * 管理画面（学習用：空実装）
 */
app.get("/admin/products", (req, res) => {
  let errorMessage;
  connection.query(
    "SELECT* FROM products ORDER BY id DESC",
    (error,results)=>{
      if (error)errorMessage = error.message;
      res.render("admin/products/index.ejs", { products: results ||[], errorMessage: "" });
    }
  )
  
});

app.get("/admin/products/new", (req, res) => {
  res.render("admin/products/new.ejs", { errorMessage: "" });
});
//追加した★の数のデータを送りたい
app.post("/admin/products/create", (req, res)=>{
  connection.query(
    "INSERT INTO products (name, price, image_url, stock, description,star_rate) VALUES (?,?,?,?,?,?)",
    [req.body.name, req.body.price, req.body.image_url, req.body.stock, req.body.description, req.body.star_rate],
    (error, results)=>{
      if(error){
        console.error(error);
      }
      res.redirect('/admin/products');
    }
  );
});

app.get("/admin/products/edit/:id", (req, res)=>{
  let errorMessage;
  //指定のIDの商品データをデータベースから取得
  connection.query(
    "SELECT* FROM products where id=?",
    [req.params.id],
    (error,results)=>{
      //エラーの場合は、エラーメッセージを作成
      if (error) errorMessage = error.message;
      //edit.ejsに商品一覧or エラーメッセージを渡す
    res.render("admin/products/edit.ejs", {product:results[0]||[], errorMessage });
    }
  )
  
});
app.post("/admin/products/update/:id",(req,res)=>{
  //商品更新のフォームからデータを受けて、データベースを更新
  connection.query(
    'UPDATE products SET name =?,price=?,image_url=?,stock=?,description=?,star_rate=? WHERE id=?',
    [req.body.name,req.body.price,req.body.image_url,req.body.stock,req.body.description,req.body.star_rate,req.params.id],
    (error,results)=>{
      if (error){
        console.error(error);
      }
      //商品一覧にリダイレクト（商品更新されているはず）
      res.redirect("/admin/products");
    }
  )
});


app.post("/submit_review",(req,res)=>{
  console.log("------- 受信データ -------");
  console.log("product_id:", req.body.product_id);
  console.log("review:", req.body.review);
  console.log("star_rate:", req.body.star_rate);
  console.log("--------------------------");
  //口コミ投稿内容をデータベース登録
  connection.query(
    "INSERT INTO reviews  (product_id, review, star_rate) VALUES (?,?,?)",
    [req.body.product_id, req.body.review, req.body.star_rate],
    (error, results)=>{
      if(error){
        console.error("データベース登録エラー:", error);
      } else {
        console.log("データベース登録成功！");
      }
      res.redirect('/admin/products');
    }
  )
  
});


app.get("/admin/orders/show", (req, res)=>{
  res.render("admin/orders/show.ejs", 
    { order: {
        id:"999",
        quantity: "1",
        price: "1500",
        name:"製品名です",
        image_url: "https://placehold.jp/79b74a/ffffff/400x400.png?text=*image*%0AUntitled"
      }});
});

app.get("/admin/orders",(req,res)=>{
  let errorMessage;

  //注文一覧をデータベースから取得
  connection.query(
    "SELECT o.*,p.name FROM orders as o JOIN products as p on o.product_id=p.id",
    (error,results)=>{
      //エラーの場合は、エラーメッセージを作成
      if(error)errorMessage=error.message;

      //index.ejsに注文一覧orエラーメッセージを渡す
      res.render("admin/orders/index.ejs",{orders:results || [] ,errorMessage:errorMessage});
    }
  )
});
app.get("/admin/orders/show/:id",(req,res)=>{
  let errorMessage;

  //1件の注文データの詳細を取得する
  connection.query(
    //*のままだとEJSで、idが商品idになってしまう
    "select o.*,p.name,p .price, p.image_url FROM orders as o JOIN products as p on o.product_id= p.id where o.id=?",
    [req.params.id],
    (error,result)=>{
      if(error)errorMessage=error.message;
      //show.ejsに注文詳細orエラーメッセージを渡す
      //console.log(result[0]);
      res.render("admin/orders/show.ejs",{order:result[0]||[],errorMessage});
    }
  )
});

/*
 * 商品詳細
 */
app.get("/:id", (req, res) => {
  let errorMessage = "";
  const id = req.params.id;

  const referrerUrl = req.get('Referer'); // HTTPヘッダーからRefererを取得
  console.log("前のページのURL:", referrerUrl);

  connection.query("SELECT * FROM products WHERE id = ?", 
    [id], 
    (error, results) => {
      if (error) errorMessage = error.message;
      else if (!results || results.length === 0) errorMessage = "商品が見つかりませんでした";
      res.render("detail.ejs", 
        { product: (results && results[0]) || {}, errorMessage, ref_url: referrerUrl }
        );
    }
    );
});

/*
 * 起動
 */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("TCPポート" + PORT + "番にてNode.jsサーバ稼働開始");
});

module.exports = app;
