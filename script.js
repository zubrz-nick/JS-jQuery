const FinCore = (function($) {
    const State = {
        data: { transactions: [], searchQuery: '' },
        listeners: [],
        subscribe(cb) { this.listeners.push(cb); },
        update(updates) { 
            this.data = { ...this.data, ...updates }; 
            this.listeners.forEach(cb => cb(this.data)); 
        }
    };

    const Auth = {
        usersKey: 'fos_users_list_v8',
        sessionKey: 'fos_session_v8',
        init() {
            this.bind();
            const s = localStorage.getItem(this.sessionKey);
            if (s) this.complete(s);
        },
        bind() {
            $(document).on('click', '.auth-tab', function() {
                $('.auth-tab').removeClass('active'); $(this).addClass('active');
                $('.auth-form').removeClass('active'); $(`#${$(this).data('target')}`).addClass('active');
            });
            $(document).on('submit', '#register-form', (e) => {
                e.preventDefault();
                const u = $(e.target).find('[name="username"]').val().trim();
                const p = $(e.target).find('[name="password"]').val().trim();
                let users = JSON.parse(localStorage.getItem(this.usersKey) || '[]');
                if (users.some(x => x.username === u)) return alert("Логин занят!");
                users.push({ username: u, password: p });
                localStorage.setItem(this.usersKey, JSON.stringify(users));
                alert("Аккаунт создан! Войдите."); $('.auth-tab[data-target="login-form"]').click();
            });
            $(document).on('submit', '#login-form', (e) => {
                e.preventDefault();
                const u = $(e.target).find('[name="username"]').val().trim();
                const p = $(e.target).find('[name="password"]').val().trim();
                const users = JSON.parse(localStorage.getItem(this.usersKey) || '[]');
                if (users.some(x => x.username === u && x.password === p)) {
                    localStorage.setItem(this.sessionKey, u); this.complete(u);
                } else alert("Неверный логин или пароль!");
            });
        },
        complete(user) {
            $('body').addClass('is-authed');
            DB.init(user);
        }
    };

    const DB = {
        key: '',
        init(user) {
            this.key = `fos_data_${user}`;
            const d = localStorage.getItem(this.key);
            if (d) State.update({ transactions: JSON.parse(d) });
            UI.init();
        },
        save(tx) {
            const d = [...State.data.transactions, tx];
            localStorage.setItem(this.key, JSON.stringify(d));
            State.update({ transactions: d });
        },
        del(id) {
            const d = State.data.transactions.filter(t => t.id !== id);
            localStorage.setItem(this.key, JSON.stringify(d));
            State.update({ transactions: d });
        }
    };

    const UI = {
        charts: {},
        init() {
            this.bind();
            State.subscribe(() => { this.refresh(); });
            this.refresh();
            if(localStorage.getItem('fos_theme') === 'light') $('body').addClass('light-theme');
        },
        bind() {
            $(document).on('click', '.nav-item[data-view]', function() {
                const v = $(this).data('view');
                $('.nav-item').removeClass('active'); $(this).addClass('active');
                $('.view-section').removeClass('active'); $(`#view-${v}`).addClass('active');
                setTimeout(() => UI.syncCharts(), 100);
            });
            $(document).on('click', '#btn-new-tx', () => $('#modal-tx').css('display', 'flex'));
            $(document).on('click', '.btn-close, .modal-overlay', (e) => { if(e.target === e.currentTarget) $('.modal-overlay').hide(); });
            $(document).on('submit', '#form-tx', function(e) {
                e.preventDefault();
                DB.save({
                    id: Date.now().toString(), date: new Date().toISOString(),
                    desc: $(this).find('[name="desc"]').val(), category: $(this).find('[name="category"]').val(),
                    amount: parseFloat($(this).find('[name="amount"]').val()), type: $(this).find('[name="type"]').val()
                });
                this.reset(); $('.modal-overlay').hide();
            });
            $(document).on('click', '.btn-del', function() { if(confirm("Удалить?")) DB.del($(this).data('id').toString()); });
            $(document).on('click', '#theme-toggle', () => {
                $('body').toggleClass('light-theme');
                localStorage.setItem('fos_theme', $('body').hasClass('light-theme') ? 'light' : 'dark');
            });
            
            // ФИКС ЭКСПОРТА В EXCEL
            $(document).on('click', '#export-csv', () => {
                const data = State.data.transactions;
                if (!data.length) return alert("Нет данных");
                let csv = "Дата;Описание;Категория;Сумма;Тип\n";
                data.forEach(t => csv += `${new Date(t.date).toLocaleDateString()};${t.desc};${t.category};${t.amount};${t.type === 'income' ? 'Доход' : 'Расход'}\n`);
                const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
                const link = document.createElement("a");
                link.href = URL.createObjectURL(blob);
                link.download = `report_${new Date().toLocaleDateString()}.csv`;
                link.click();
            });

            $(document).on('input', '#search-tx', (e) => State.update({ searchQuery: e.target.value }));
        },
        refresh() {
            this.drawKPI();
            this.drawTable();
            this.syncCharts();
        },
        drawKPI() {
            const d = State.data.transactions;
            const inc = d.filter(t => t.type === 'income').reduce((a, b) => a + b.amount, 0);
            const exp = d.filter(t => t.type === 'expense').reduce((a, b) => a + b.amount, 0);
            $('#kpi-net').text(`${(inc - exp).toLocaleString()} ₽`).css('color', (inc-exp) >= 0 ? '#10b981' : '#ef4444');
            $('#kpi-inc').text(`+${inc.toLocaleString()} ₽`);
            $('#kpi-exp').text(`-${exp.toLocaleString()} ₽`);
        },
        syncCharts() {
            const v = $('.view-section.active').attr('id');
            if (v === 'view-dashboard') this.renderMain();
            if (v === 'view-analytics') this.renderPie();
        },
        renderMain() {
            const ctx = document.getElementById('cashflow-chart'); if(!ctx) return;
            if(this.charts.main) this.charts.main.destroy();
            const hist = {}; 
            [...State.data.transactions].sort((a,b)=>new Date(a.date)-new Date(b.date)).forEach(t => {
                const d = new Date(t.date).toLocaleDateString();
                hist[d] = (hist[d] || 0) + (t.type === 'income' ? t.amount : -t.amount);
            });
            this.charts.main = new Chart(ctx, { 
                type: 'line', 
                data: { labels: Object.keys(hist).slice(-10), datasets: [{ label: 'Баланс', data: Object.values(hist).slice(-10), borderColor: '#6366f1', tension: 0.4, fill: true, backgroundColor: 'rgba(99, 102, 241, 0.1)' }] },
                options: { responsive: true, maintainAspectRatio: false }
            });
        },
        renderPie() {
            const ctx = document.getElementById('pie-chart'); if(!ctx) return;
            if(this.charts.pie) this.charts.pie.destroy();
            const cats = {}; State.data.transactions.filter(t => t.type === 'expense').forEach(t => { cats[t.category] = (cats[t.category] || 0) + t.amount; });
            this.charts.pie = new Chart(ctx, { type: 'doughnut', data: { labels: Object.keys(cats), datasets: [{ data: Object.values(cats), backgroundColor: ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'] }] }, options: { responsive: true, maintainAspectRatio: false } });
            
            const $s = $('#stats-summary').empty();
            const exp = State.data.transactions.filter(t=>t.type==='expense');
            $s.append(`<div class="stat-item"><span>Всего трат</span><b>: ${exp.length}</b></div>`);
            $s.append(`<div class="stat-item"><span>Средний чек</span><b>: ${exp.length ? Math.round(exp.reduce((a,b)=>a+b.amount,0)/exp.length) : 0} ₽</b></div>`);
        },
        drawTable() {
            const $b = $('#tx-tbody').empty();
            const query = State.data.searchQuery.toLowerCase();
            State.data.transactions.filter(t => t.desc.toLowerCase().includes(query)).slice().reverse().forEach(t => {
                $b.append(`<tr><td>${new Date(t.date).toLocaleDateString()}</td><td><b>${t.desc}</b><br><small>${t.category}</small></td><td class="${t.type === 'income'?'text-success':'text-danger'}">${t.type==='income'?'+':'-'}${t.amount.toLocaleString()} ₽</td><td><button class="btn btn-sm btn-del" data-id="${t.id}">🗑️</button></td></tr>`);
            });
        }
    };
    return { start: () => Auth.init(), logout: () => { localStorage.removeItem('fos_session_v8'); location.reload(); } };
})(jQuery);

$(document).ready(() => FinCore.start());