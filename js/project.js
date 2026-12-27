$(document).ready(function() {
    $("#stdfrm").on("submit", function(e) {
        e.preventDefault();
        $("#pmessage").html(N.getLangData().LOADING + "...");
        var news = $("#sendnews");
        var issue = $("#sendissue").is(":checked");
        // opened now, with the click: after the answer the browser would block it
        var tab = issue ? window.open("", "_blank") : null;
        N.json.project.newPost({
            message: $("#frmtxt").val(),
            to: $(this).data("to"),
            news: news.length && news.is(":checked") ? "1" : "0",
            issue: issue ? "1" : "0",
            language: $(this).find('[name="lang"]').val()
        }, function(data) {
            if (data.status == "ok") {
                $("#showpostlist").click();
                $("#frmtxt").val("");
            }
            $("#pmessage").html(data.message);
            if (data.issue && tab) {
                tab.opener = null;
                tab.location.href = data.issue;
            } else if (data.issue) {
                // the browser blocked the tab: the link stays there
                $("#pmessage").append(" ", $("<a>", { href: data.issue, target: "_blank", rel: "noopener", text: "GitHub" }));
                return;
            } else if (tab) {
                tab.close();
            }
            setTimeout(function() {
                $("#pmessage").html("");
            }, 5e3);
        });
    });
});