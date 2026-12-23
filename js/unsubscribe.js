$(document).ready(function() {
    // the link of the email only shows this page: unsubscribing is this POST
    $("#unsubscribefrm").submit(function(e) {
        e.preventDefault();
        var form = $(this);
        $("#error").html(N.getLangData().LOADING);
        N.json.post("/pages/unsubscribe.json.php", form.serialize(), function(d) {
            $("#error").html(d.message);
            if (d.status == "ok") {
                form.hide();
            }
        });
    });
});
