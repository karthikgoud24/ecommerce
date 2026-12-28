$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
$win=[Windows.Forms.Form]::new()
$win.Text='Karimnagar Fish Shop | Update owner sign-in'
$win.ClientSize=[Drawing.Size]::new(580,460)
$win.Font=[Drawing.Font]::new('Segoe UI',10)
$win.StartPosition='CenterScreen'
$win.FormBorderStyle='FixedDialog'
$win.MaximizeBox=$false
$win.AutoScaleMode='None'
$win.AutoScroll=$true
$win.BackColor=[Drawing.Color]::FromArgb(245,249,248)
$win.ForeColor=[Drawing.Color]::FromArgb(16,48,49)
function Add-ResetControl($kind,$caption,$x,$y,$w,$h) {
  $control=New-Object ("System.Windows.Forms."+$kind)
  $control.Text=$caption
  $control.SetBounds($x,$y,$w,$h)
  $win.Controls.Add($control)
  return $control
}
$title=Add-ResetControl Label 'Update owner sign-in' 24 16 525 38
$title.Font=[Drawing.Font]::new('Segoe UI',18,[Drawing.FontStyle]::Bold)
$null=Add-ResetControl Label 'Karimnagar Fish Shop   /   ecommerce.gkarthikgoud2412.workers.dev' 26 60 530 28
$null=Add-ResetControl Label '1. Enter the email you want to use for owner sign-in' 26 101 526 25
$mail=Add-ResetControl TextBox '' 28 128 520 34
$mail.MaxLength=254
$null=Add-ResetControl Label '2. Save this new password in your password manager' 26 172 530 25
$pw=Add-ResetControl TextBox $inputData.password 28 199 520 34
$pw.UseSystemPasswordChar=$true
$pw.ReadOnly=$true
$pw.Font=[Drawing.Font]::new('Consolas',12)
$show=Add-ResetControl CheckBox 'Show password to select and copy' 28 237 520 26
$show.Add_CheckedChanged({$pw.UseSystemPasswordChar= -not $show.Checked})
$saved=Add-ResetControl CheckBox 'I saved this new password and want to replace the current login.' 28 273 530 27
$null=Add-ResetControl Label 'Your owner ID and authenticator stay the same. Use your existing Shop owner code on the website after the update.' 26 310 522 49
$msg=Add-ResetControl Label '' 26 359 528 25
$msg.ForeColor=[Drawing.Color]::FromArgb(155,48,24)
$save=Add-ResetControl Button 'Update sign-in' 27 392 194 44
$save.FlatStyle='Flat'
$save.BackColor=[Drawing.Color]::FromArgb(10,82,75)
$save.ForeColor=[Drawing.Color]::White
$cancel=Add-ResetControl Button 'Cancel' 235 392 110 44
$cancel.DialogResult='Cancel'
$win.CancelButton=$cancel
$save.Add_Click({
  if($mail.Text.Trim() -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$'){$msg.Text='Enter your email address.';return}
  if(-not $saved.Checked){$msg.Text='Save the password, then tick the confirmation.';return}
  $win.DialogResult='OK'
  $win.Close()
})
$win.Add_Shown({$win.Activate();$null=$mail.Focus()})
$timer=[Windows.Forms.Timer]::new()
$timer.Interval=1200000
$timer.Add_Tick({$timer.Stop();$win.Close()})
try{
  if($inputData.test){
    if(-not $pw.UseSystemPasswordChar -or $pw.Text.Length -ne 32 -or !$pw.ReadOnly){throw 'Invalid dialog'}
    [Console]::Write('ready')
  }else{
    $timer.Start()
    if($win.ShowDialog() -eq 'OK' -and $saved.Checked){[Console]::Write($mail.Text.Trim())}
  }
}finally{$timer.Dispose();$win.Dispose()}
